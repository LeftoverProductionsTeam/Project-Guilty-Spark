//! Read-only, release-pinned Invader parsing of stable changed H1 loose tags.
//! The validator is not the writer. Launch context never proves write attribution.
use super::core;
use super::*;
use core::native_tag_integrity::{Finding, Report};
use core::working_tag_changes::Hashes;
use std::{collections::BTreeMap, process::Command};
const VALIDATOR_SHA: &str = "02e5f41da7f5dbfade250921869239f8d21c36c336cb0be081a9910dca17aa12";
const VERSION: &str = "Invader 0.55.0.r4134.33518109";
#[derive(Default)]
pub(super) struct Cache {
    results: BTreeMap<String, (String, Finding)>,
}
const MAX_FIELD_STREAM:u64=64*1024*1024;
const MAX_REVIEW_FIELDS:usize=core::native_operations::MAX_SCENARIO_REVIEW_BYTES;
fn output<R: Read + Send + 'static>(reader:R,identity:bool)->std::thread::JoinHandle<(String,bool)> {
    output_bounded(reader,identity,512*1024)
}
fn output_bounded<R: Read + Send + 'static>(mut reader:R,identity:bool,text_limit:usize)->std::thread::JoinHandle<(String,bool)> {
    std::thread::spawn(move||{
        use sha2::{Digest,Sha256};
        let mut digest=Sha256::new();let mut bytes=0u64;
        let mut data=Vec::new();let mut cut=false;let mut block=[0;4096];
        loop {match reader.read(&mut block) {
            Ok(0)=>break,
            Err(_)=>{cut=true;break;},
            Ok(n)=>{
                bytes=bytes.saturating_add(n as u64);
                if identity {cut|=bytes>MAX_FIELD_STREAM;if !cut{digest.update(&block[..n]);}}
                else{let room=text_limit.saturating_sub(data.len());cut|=n>room;data.extend_from_slice(&block[..n.min(room)]);}
            }
        }}
        if identity {(format!("{}:{bytes}",core::hex_bytes(digest.finalize())),cut)}
        else{(String::from_utf8_lossy(&data).replace("\r\n","\n"),cut)}
    })
}
pub(super) fn reader_root(tags: &Path, relative: &str) -> Reply<PathBuf> {
    core::safe_relative(relative).map_err(error)?;
    if relative.starts_with('-') {
        return Err("Native tag path cannot begin with a tool option".into());
    }
    core::reject_links(tags).map_err(error)?;
    // On Windows canonicalization retains the extended-length prefix. Passing
    // an ordinary 260-character tag filename makes this pinned Invader fail.
    fs::canonicalize(tags).map_err(error)
}
pub(super) fn fields(
    executable: &Path,
    tags: &Path,
    relative: &str,
) -> Reply<(bool, String, bool)> {
    read_keys(executable,tags,relative,&["-L".into()])
}
/// Internal source review compares the complete native listing. UI previews
/// and other tag classes retain the ordinary 512 KiB text limit.
pub(super) fn review_fields(executable: &Path, tags: &Path, relative: &str) -> Reply<(bool, String, bool)> {
    let limit = if relative.ends_with(".scenario") {
        MAX_REVIEW_FIELDS
    } else if relative.ends_with(".gbxmodel") {
        // The M6D first-person model emits about 3.45 MB, primarily vertices.
        // Keep every field available for the unrelated-field preservation check.
        8 * 1024 * 1024
    } else {
        return fields(executable, tags, relative);
    };
    read_keys_bounded(executable, tags, relative, &["-L".into()], false, limit)
}
/// Read only the real seat table, not megabytes of unrelated animation frames.
pub(super) fn animation_seats(executable:&Path,tags:&Path,relative:&str)->Reply<Vec<String>>{
    if !relative.ends_with(".model_animations"){return Err("Pilot seat review requires a native animation graph".into());}
    let(valid,text,cut)=read_keys(executable,tags,relative,&["-C".into(),"units".into()])?;
    if !valid||cut{return Err(format!("Native animation seat count unavailable: {}",text.chars().take(240).collect::<String>()));}
    let count=text.trim().parse::<usize>().map_err(|_|"Native animation seat count is invalid")?;if count>32{return Err("Native graph exceeds32unit seats".into());}if count==0{return Ok(vec![]);}
    let keys=(0..count).flat_map(|index|["-G".into(),format!("units[{index}].label")]).collect::<Vec<_>>();
    let(valid,text,cut)=read_keys(executable,tags,relative,&keys)?;if !valid||cut{return Err(format!("Native animation seat labels unavailable: {}",text.chars().take(240).collect::<String>()));}
    let labels=text.lines().map(str::to_owned).collect::<Vec<_>>();if labels.len()!=count||labels.iter().any(|label|label.len()>31||label.chars().any(char::is_control)){return Err("Native animation seat labels differ from their count or shape".into());}Ok(labels)
}
pub(super) fn weapon_animation_label(executable:&Path,tags:&Path,relative:&str)->Reply<String>{
    let (valid,text,cut)=read_keys(executable,tags,relative,&["-G".into(),"label".into()])?;
    let label=text.trim();
    if !valid||cut||label.is_empty()||label.len()>31||label.chars().any(char::is_control){
        return Err("Native weapon animation label is unavailable".into());
    }
    Ok(label.to_string())
}
pub(super) fn standing_weapon_labels(executable:&Path,tags:&Path,relative:&str)->Reply<Vec<String>>{
    let seats=animation_seats(executable,tags,relative)?;
    let keys=seats.iter().enumerate().filter(|(_,seat)|seat.eq_ignore_ascii_case("stand")).flat_map(|(index,_)|
        ["-G".into(),format!("units[{index}].weapons[*].weapon_types[*].label")]).collect::<Vec<String>>();
    if keys.is_empty(){return Ok(vec![]);}
    let (valid,text,cut)=read_keys(executable,tags,relative,&keys)?;
    if !valid||cut{return Err("Native standing weapon animation labels are unavailable".into());}
    let labels=text.lines().map(str::trim).filter(|value|!value.is_empty()).collect::<Vec<_>>();
    if labels.len()>1024||labels.iter().any(|label|label.len()>31||label.chars().any(char::is_control)){
        return Err("Native standing weapon labels exceed their bounds".into());
    }
    Ok(labels.into_iter().map(str::to_string).collect())
}

fn read_keys(executable:&Path,tags:&Path,relative:&str,keys:&[String])->Reply<(bool,String,bool)>{read_keys_mode(executable,tags,relative,keys,false)}
// Full native deserialization and field traversal, bounded in time and total
// bytes. Hash every emitted field instead of retaining a truncated listing.
fn field_identity(executable:&Path,tags:&Path,relative:&str)->Reply<(bool,String,bool)>{read_keys_mode(executable,tags,relative,&["-L".into()],true)}
fn read_keys_mode(executable:&Path,tags:&Path,relative:&str,keys:&[String],identity:bool)->Reply<(bool,String,bool)>{read_keys_bounded(executable,tags,relative,keys,identity,512*1024)}
fn read_keys_bounded(executable:&Path,tags:&Path,relative:&str,keys:&[String],identity:bool,text_limit:usize)->Reply<(bool,String,bool)>{
    let tags = reader_root(tags, relative)?;
    let mut command = Command::new(executable);
    command.args(["-t",tags.to_str().ok_or("Tag path is not Unicode")?]).args(keys).arg(relative);
    command
        .current_dir(executable.parent().ok_or("Validator has no directory")?)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut child = command.spawn().map_err(error)?;
    let stdout = output_bounded(child.stdout.take().ok_or("Missing validator stdout")?,identity,text_limit);
    let stderr = output(child.stderr.take().ok_or("Missing validator stderr")?,false);
    let began = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(error)? {
            break Some(status);
        }
        if began.elapsed() > Duration::from_secs(5) {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(Duration::from_millis(20));
    };
    let (stdout, out_cut) = stdout
        .join()
        .map_err(|_| "Validator stdout reader failed")?;
    let (stderr, err_cut) = stderr
        .join()
        .map_err(|_| "Validator stderr reader failed")?;
    let Some(status) = status else {
        return Ok((
            false,
            "Read-only validator timed out; semantic validity is unverified.".into(),
            true,
        ));
    };
    Ok((
        status.success(),
        if status.success() {
            stdout
        } else {
            stderr.lines().take(4).collect::<Vec<_>>().join(" ")
        },
        out_cut || err_cut,
    ))
}
#[cfg(test)]
mod path_tests {
    use super::*;
    #[test]
    fn full_field_identity_covers_large_tail_without_weakening_display_or_stream_limits(){
        let data=vec![b'x';600*1024];
        assert!(output(std::io::Cursor::new(data.clone()),false).join().unwrap().1);
        let (before,cut)=output(std::io::Cursor::new(data.clone()),true).join().unwrap();assert!(!cut);
        let mut changed=data;*changed.last_mut().unwrap()=b'y';
        let (after,cut)=output(std::io::Cursor::new(changed),true).join().unwrap();assert!(!cut);assert_ne!(before,after);
        assert!(output(std::io::repeat(0).take(MAX_FIELD_STREAM+1),true).join().unwrap().1);
        struct Broken;impl Read for Broken{fn read(&mut self,_:&mut [u8])->std::io::Result<usize>{Err(std::io::Error::other("simulated read failure"))}}
        assert!(output(Broken,true).join().unwrap().1);
    }
    #[test]
    fn complete_source_review_retains_preview_and_integrity_limits(){
        let data=vec![b'x';600*1024];
        assert!(output(std::io::Cursor::new(data.clone()),false).join().unwrap().1);
        let(text,cut)=output_bounded(std::io::Cursor::new(data.clone()),false,MAX_REVIEW_FIELDS).join().unwrap();
        assert!(!cut);assert_eq!(text.as_bytes(),data);
        let(text,cut)=output_bounded(std::io::repeat(b'x').take(MAX_REVIEW_FIELDS as u64+1),false,MAX_REVIEW_FIELDS).join().unwrap();
        assert!(cut);assert_eq!(text.len(),MAX_REVIEW_FIELDS);
    }
    #[test]
    #[ignore="Requires explicit installed Invader and legitimate read-only scenario exceeding512KiB"]
    fn installed_large_scenario_review_keeps_complete_native_source(){
        let executable=PathBuf::from(std::env::var_os("SPARK_NATIVE_INVADER_EDIT").expect("Installed reader"));
        assert_eq!(maps::hash_file(&executable).unwrap(),VALIDATOR_SHA);
        let tags=PathBuf::from(std::env::var_os("SPARK_NATIVE_SCENARIO_TAG_ROOT").expect("Read-only prepared scenario"));
        let tag="be_native.scenario";let before=maps::hash_file(&tags.join(tag)).unwrap();
        let(valid,_,cut)=fields(&executable,&tags,tag).unwrap();assert!(valid&&cut,"Display still refuses oversized values");
        let(valid,text,cut)=review_fields(&executable,&tags,tag).unwrap();assert!(valid&&!cut);assert!(text.contains("structure_bsps[1]"));assert!(text.contains("spirit_driver"));
        assert_eq!(before,maps::hash_file(&tags.join(tag)).unwrap());
        println!("Complete native source review PASS: {}retained bytes; display bound unchanged; sourceSHA={before}",text.len());
    }
    #[test]
    fn reader_rejects_traversal_and_option_tags_before_process_launch() {
        let dir = tempfile::tempdir().unwrap();
        assert!(reader_root(dir.path(), "../outside.weapon").is_err());
        assert!(reader_root(dir.path(), "-L").is_err());
    }
    #[test]
    #[ignore="Requires explicit installed Invader and legitimate read-only prepared pilot graphs"]
    fn installed_pilot_seat_projection_preserves_sources_and_stream_bounds(){
        let executable=PathBuf::from(std::env::var_os("SPARK_NATIVE_INVADER_EDIT").expect("Explicit installed native reader"));let tags=PathBuf::from(std::env::var_os("SPARK_NATIVE_PILOT_TAG_ROOT").expect("Explicit read-only native tagset"));
        for (tag,seat,large) in [("characters/marine/marine.model_animations","P-driver",true),("forerunner/transport/spirit_pilot.model_animations","c_dropship driver",false)]{
            let file=tags.join(tag);let before=maps::hash_file(&file).unwrap();let labels=animation_seats(&executable,&tags,tag).unwrap();assert!(labels.len()<=32);assert_eq!(labels.iter().filter(|label|label.as_str()==seat).count(),1);
            if large{for reader in [fields,review_fields]{let(valid,_,cut)=reader(&executable,&tags,tag).unwrap();assert!(valid&&cut,"Large non-scenario inventory must retain its existing truncation guard");}}
            assert_eq!(before,maps::hash_file(&file).unwrap());println!("Installed bounded pilot seats PASS: {tag}; {}labels; exact={seat}; sourceSHA={before}; originals unchanged",labels.len());
        }
    }
    #[test]
    #[cfg(windows)]
    fn reader_preserves_extended_length_native_tag_roots() {
        let dir = tempfile::tempdir().unwrap();
        let tags = dir
            .path()
            .join("deep source workspace".repeat(6))
            .join("retained native revision".repeat(6))
            .join("tags");
        fs::create_dir_all(&tags).unwrap();
        let relative = "owned.scenery";
        fs::write(tags.join(relative), b"unchanged source").unwrap();
        assert!(tags.join(relative).as_os_str().len() >= 260);
        let root = reader_root(&tags, relative).unwrap();
        assert!(root.to_string_lossy().starts_with("\\\\?\\"));
        assert_eq!(fs::read(root.join(relative)).unwrap(), b"unchanged source");
    }
}
/// Native tag readers/writers use the source authoring profile. Do not route
/// CE QuickForge through the separately restricted MCC imported-map converter.
pub(super) fn invader_directory(state: &AppState, project: &Project) -> Reply<PathBuf> {
    let ce_target=project.active_build_target.as_ref().and_then(|id|project.build_targets.iter().find(|target|&target.id==id)).is_some_and(|target|matches!(target.runtime_id,runtime::RuntimeId::HaloCustomEdition|runtime::RuntimeId::ChupathingyCe));
    let directory=if ce_target||project.quick_forge.as_ref().is_some_and(|doc|matches!(doc.runtime_id,runtime::RuntimeId::HaloCustomEdition|runtime::RuntimeId::ChupathingyCe)) {
        forge_build::tools_for_target(project,forge_tools(state)?).map_err(error)?.invader_directory
    }else{project_tools(state,project)?.invader_directory};
    directory.ok_or_else(||"Configure the tested Invader build for native source checks and reviewed operations".into())
}
pub(super) fn installed(state: &AppState, project: &Project) -> Reply<PathBuf> {
    let directory = invader_directory(state, project)?;
    let file = directory.join("invader-edit.exe");
    core::reject_links(&file).map_err(error)?;
    if maps::hash_file(&file).map_err(error)? != VALIDATOR_SHA {
        return Err("Configured Invader differs from the tested 0.55.0.r4134.33518109 validator. Live semantic checks are unverified; source/build validation remains available.".into());
    }
    Ok(file)
}
impl Cache {
    pub(super) fn scan(
        &mut self,
        state: &AppState,
        project: &Project,
        root: &Path,
        starting: Option<(&Path, &Hashes)>,
        baseline: &Hashes,
        current: &Hashes,
        report: &mut Report,
        limit: usize,
    ) -> Reply<()> {
        if report.invalid_files > 0 || report.pending_files > 0 {
            return Ok(());
        }
        let changed: Vec<_> = current
            .iter()
            .filter(|(path, hash)| baseline.get(*path) != Some(*hash))
            .collect();
        if changed.is_empty() {
            return Ok(());
        }
        let executable = match installed(state, project) {
            Ok(path) => path,
            Err(detail) => {
                report.semantic_unverified_files += changed.len();
                report.findings.push(Finding {
                    path: "Native validator".into(),
                    state: "unverified".into(),
                    detail,
                });
                return Ok(());
            }
        };
        let mut read = 0;
        for (path, hash) in changed {
            core::safe_relative(path).map_err(error)?;
            if self
                .results
                .get(path)
                .is_none_or(|(known, _)| known != hash)
            {
                if read >= limit {
                    report.pending_files += 1;
                    continue;
                }
                read += 1;
                let file = root.join(core::safe_relative(path).map_err(error)?);
                core::reject_links(&file).map_err(error)?;
                let finding = if fs::metadata(&file).map_err(error)?.len() > 64 * 1024 * 1024 {
                    Finding{path:path.clone(),state:"unverified".into(),detail:"Tag exceeds the 64 MiB live native-parser bound; review/compile it through its native kit.".into()}
                } else {
                    let (valid, values, truncated) = field_identity(&executable, root, path)?;
                    if maps::hash_file(&file).map_err(error)? != *hash {
                        report.pending_files += 1;
                        continue;
                    }
                    let (state, detail) = if truncated {
                        ("unverified",format!("{VERSION} diagnostic output exceeded its bound or timed out; not accepted as a parser pass."))
                    } else if !valid {
                        ("invalid",format!("{VERSION} rejected the native structure: {values}. Validator identity is separate from the writing tool."))
                    } else if let Some((starting, expected_hashes)) =
                        starting.filter(|(p, _)| p.join(path).is_file())
                    {
                        let trusted = expected_hashes.get(path).is_some_and(|expected| {
                            maps::hash_file(&starting.join(path)).is_ok_and(|h| &h == expected)
                        });
                        let (old_valid, old_values, old_cut) = field_identity(&executable, starting, path)?;
                        if !trusted || !old_valid || old_cut {
                            ("unverified",format!("{VERSION} parsed this save, but cannot establish a complete comparison against its starting source."))
                        } else if old_values == values {
                            ("equivalent",format!("{VERSION}: exposed typed fields match the starting source. Binary differences alone do not prove corruption. Opaque data is retained separately and still needs review."))
                        } else {
                            ("changed",format!("{VERSION}: native structure parses and exposed typed fields differ from the starting source. Review intentional field changes; parser acceptance is not gameplay proof."))
                        }
                    } else {
                        ("parsed",format!("{VERSION} parsed this save; no immutable starting source is available for field comparison."))
                    };
                    Finding {
                        path: path.clone(),
                        state: state.into(),
                        detail,
                    }
                };
                self.results.insert(path.clone(), (hash.clone(), finding));
            }
            let finding = &self.results[path].1;
            match finding.state.as_str() {
                "invalid" => report.invalid_files += 1,
                "unverified" => report.semantic_unverified_files += 1,
                "equivalent" => {
                    report.native_parser_checked_files += 1;
                    report.equivalent_field_files += 1;
                }
                "changed" => {
                    report.native_parser_checked_files += 1;
                    report.changed_field_files += 1;
                }
                _ => {
                    report.native_parser_checked_files += 1;
                }
            }
            report.push_finding(finding.clone());
        }
        Ok(())
    }
}
