use super::*;
use sha2::{Digest, Sha256};

#[test]
fn assembly_graph_expands_shared_and_cyclic_targets_once() {
    let query=ReferenceQuery{game:"Halo 3".into(),build:String::new(),index:1,class:"weap".into(),
        name:String::new(),size:4,fields:vec![],schemas:Some(Default::default())};
    let mut visited=Vec::new();
    let hits=query.trace(|owner,_|{
        visited.push(owner);
        let targets=match owner {
            1=>vec![2,3],2=>vec![1,4],3=>vec![4,5],4=>return invalid("Missing data."),
            5=>vec![],_=>panic!("unknown slot"),
        };
        Ok(targets.into_iter().map(|target|ReferenceHit{
            owner,target:Some(target),path:vec![],datum:target as u32,issue:None
        }).collect())
    }).unwrap();
    assert_eq!(visited,vec![1,2,3,4,5]);
    assert_eq!(hits.len(),6);
    assert!(hits[3].issue.as_ref().unwrap().contains("Missing data"));
    assert_eq!(hits[4].target,Some(4));
}

#[test]
fn reference_blocks_reject_wrong_salts_and_invalid_offsets() {
    let mut entries=[0u8;16];
    entries[4..8].copy_from_slice(&1u32.to_le_bytes());
    entries[8..12].copy_from_slice(&0x12340000u32.to_le_bytes());
    let tags=vec![(0,"test".into(),"root".into()),(1,"bitm".into(),"image".into())];
    let view=Placements{game:"Halo 3",index:&[],entries:&entries,tags:&tags,
        section_base:0,section_length:0,file_start:0,protected:vec![]};
    let mut query=ReferenceQuery{schemas:None,game:"Halo 3".into(),build:String::new(),index:0,
        class:"test".into(),name:"root".into(),size:12,
        fields:vec![ReferenceField{offset:0,stride:4,children:vec![
            ReferenceField{offset:0,stride:0,children:vec![]}
        ]}]};
    let mut read=|address:u64,len:usize|->Result<Vec<u8>>{
        let values=match (address,len){
            (4,12)=>[3u32,4,0],
            (16,12)=>[0x12340001,0x11110001,u32::MAX],
            _=>panic!("unexpected block"),
        };
        Ok(values.into_iter().flat_map(u32::to_le_bytes).collect())
    };
    let hits=view.references(&query,&mut read).unwrap();
    assert_eq!(hits.len(),2);
    assert_eq!(hits[0].target,Some(1));
    assert_eq!(hits[1].target,None);
    assert_eq!(hits[1].path,vec![(0,0),(0,1)]);
    query.schemas=Some(Default::default());
    let hits=view.references(&query,&mut read).unwrap();
    assert!(hits[0].issue.is_some());
    assert_eq!(hits[1].target,None);
    query.fields[0].children[0].offset=1;
    assert!(view.references(&query,&mut |_,_|panic!("out of bounds read")).is_err());
}

#[test]
#[ignore = "Requires owned MCC Halo 3 and ODST campaign maps"]
fn installed_assembly_scenario_references() {
    let root=std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    for (map,size,count,first) in [
        ("halo3/maps/010_jungle.map",0x780,13,2574071582u32),
        ("halo3odst/maps/sc100.map",0x7fc,4,2987085673u32)
    ] {
        let path=root.join(map);
        let catalog=inspect(&path).unwrap().unwrap();
        let tag=catalog.tags.iter().find(|t|t.0==8 && t.1=="scnr").unwrap();
        let query=ReferenceQuery{schemas:None,game:catalog.game.into(),build:catalog.build.clone(),index:tag.0,
            class:tag.1.clone(),name:tag.2.clone(),size,
            fields:vec![ReferenceField{offset:24,stride:108,children:vec![
                ReferenceField{offset:12,stride:0,children:vec![]}
            ]}]};
        let hits=references(&path,&query).unwrap();
        assert_eq!(hits.len(),count);
        assert_eq!(hits[0].datum,first);
        for hit in hits {
            assert!(catalog.tags.iter().any(|t|Some(t.0)==hit.target && t.1=="sbsp"));
        }
    }
}

#[test]
#[ignore = "Requires owned MCC Guardian"]
fn installed_guardian_weapon_dependencies() {
    // Lord-Zedd, XboxChaos/Assembly 6e66ee420ab682236f48fe4837dc08306cbe2995
    // Halo3MCC weap Model and hlmt Render Model links.
    let path=std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap()).join("halo3/maps/guardian.map");
    let catalog=inspect(&path).unwrap().unwrap();
    let weapon=catalog.tags.iter().find(|t|t.0==2633 && t.1=="weap").unwrap();
    let field=|offset|ReferenceField{offset,stride:0,children:vec![]};
    let query=ReferenceQuery{
        game:catalog.game.into(),build:catalog.build.clone(),index:weapon.0,
        class:weapon.1.clone(),name:weapon.2.clone(),size:0x4dc,fields:vec![field(0x34+12)],
        schemas:Some(std::collections::BTreeMap::from([
            ("hlmt".into(),ReferenceSchema{size:0x188,fields:vec![field(12)]})
        ]))
    };
    let hits=references(&path,&query).unwrap();
    assert_eq!(hits.iter().map(|h|(h.owner,h.target)).collect::<Vec<_>>(),
        vec![(2633,Some(2634)),(2634,Some(2635))]);
    assert!(hits[0].issue.is_none());
    assert!(hits[1].issue.as_ref().unwrap().contains("mode"));
}

#[test]
#[ignore = "Requires owned MCC Guardian"]
fn installed_guardian_animation_references() {
    // Assembly Halo3/jmad.xml fallback for Halo3MCC, sound reference block.
    let path=std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap()).join("halo3/maps/guardian.map");
    let catalog=inspect(&path).unwrap().unwrap();
    let graph=catalog.tags.iter().find(|t|t.0==1035 && t.1=="jmad").unwrap();
    let query=ReferenceQuery{schemas:None,game:catalog.game.into(),build:catalog.build.clone(),index:graph.0,
        class:graph.1.clone(),name:graph.2.clone(),size:0x104,
        fields:vec![ReferenceField{offset:0x20,stride:0x14,children:vec![
            ReferenceField{offset:12,stride:0,children:vec![]}
        ]}]};
    let hits=references(&path,&query).unwrap();
    assert_eq!(hits.iter().map(|h|h.target).collect::<Vec<_>>(),vec![Some(1036),Some(1037)]);
    for hit in hits {
        assert!(catalog.tags.iter().any(|t|Some(t.0)==hit.target && t.1=="snd!"));
    }
}

#[test]
#[ignore = "Requires owned MCC Guardian"]
fn guardian_material_tiling() {
    let map=std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap()).join("halo3/maps/guardian.map");
    let sha=crate::maps::hash_file(&map).unwrap();
    assert_eq!(sha,"edaf64dbe716dd14972b3fd3bf3f3277881a18163b77cda16b830459f5d16504");
    let name=r"levels\multi\guardian\sky\shaders\sky_guardian_treebark_a";
    let rows=material(&map,106,name).unwrap();
    assert_eq!(rows.len(),2);
    for (i,row) in rows.iter().enumerate(){
        assert_eq!(row.slot,i);
        assert_eq!(row.usage.as_deref(),Some(["base_map","detail_map"][i]));
        assert_eq!(row.datum,0xe1e4006e);
        let image=row.image.unwrap();
        assert_eq!((image.count,image.width,image.height,image.format,image.curve,image.mipmaps),(1,512,1024,14,1,10));
        assert_eq!(row.path,r"levels\multi\guardian\sky\bitmaps\guardian_sky_tree_a");
        assert_eq!(row.transform,Some([[5.,2.5,0.,0.],[10.,5.,0.,0.]][i]));
    }
    use base64::Engine;
    let dds=base64::engine::general_purpose::STANDARD.decode(rows[0].dds.as_ref().unwrap()).unwrap();
    assert_eq!(&dds[..4],b"DDS ");
    assert_eq!(Sha256::digest(&dds[128..]).iter().map(|b|format!("{b:02x}")).collect::<String>(),"60c417c32cb4ae3de8b74bc19d1739fb88b53beb5b59620dde4bde34a20cd94a");
    assert!(rows[1].dds.is_none());
    let shield=material(&map,164,r"objects\multi\shaders\koth_shield_generator").unwrap();
    assert_eq!(shield.iter().map(|row|row.usage.as_deref()).collect::<Vec<_>>(),
        [Some("base_map"),Some("detail_map"),Some("bump_map"),Some("self_illum_map")]);
    for (slot,expected) in ["9da4ac450a7af97c3d3acb3782cdd14c8c3eb4e65da0de98780a9d698cbda939",
        "d5b52a6d4832ad2f416d986b7a21da7f021e3cc2395854f3d88d9efc7ca89304",
        "31d7853c67284c4c4ef1f084dee6442bf4e89fe758a2cc97969e199fc3a85e5c",
        "ed576f9fa6e501012f12b99ddbb2fe25d74172b4c207cc0e746fe8983ab25fd7"].iter().enumerate(){
        let bytes=base64::engine::general_purpose::STANDARD.decode(shield[slot].dds.as_ref().unwrap()).unwrap();
        assert_eq!(Sha256::digest(&bytes[128..]).iter().map(|b|format!("{b:02x}")).collect::<String>(),*expected);
    }
    assert_eq!(&base64::engine::general_purpose::STANDARD.decode(shield[2].dds.as_ref().unwrap()).unwrap()[84..88],b"ATI2");
    for (row,expected) in shield.iter().zip([(16,3),(11,1),(33,3),(14,1)]) {
        let image=row.image.unwrap();
        assert_eq!((image.width,image.height,image.mipmaps),(256,256,8));
        assert_eq!((image.format,image.curve),expected);
    }
    let shield_name=r"objects\multi\shaders\koth_shield_generator";
    for (shader,material_name,row,expected) in [
        (106,name,&rows[0],"dc29b6cfc975b86f9c8c015684ffdb0f9de50688fe0f5cb02e117973068b07cc"),
        (164,shield_name,&shield[0],"f27cc106871c55dca2202be7fb2b4aa93c26987bec68e432737279cfe5b8e866"),
        (164,shield_name,&shield[1],"e029a274f3b91006de578fec1d6e012a201cf7a187569f483f3cf9b87535b929"),
        (164,shield_name,&shield[3],"52f448df618109d9db29c72e21dea818f93727a021ada00a77ada0b9e8926642"),
    ] {
        let texture=material_texture(&map,shader,material_name,row.datum).unwrap();
        let bytes=base64::engine::general_purpose::STANDARD.decode(texture.dds.unwrap()).unwrap();
        assert_eq!(word(&bytes,28),u32::from(row.image.unwrap().mipmaps)+1);
        let tag=crate::edition_maps::ce_bitmap_bytes(&bytes,expected).unwrap();
        assert_eq!(&tag[172..tag.len()-112],&bytes[128..]);
    }
    assert!(material_texture(&map,164,shield_name,shield[2].datum).is_err());
    assert!(material_texture(&map,106,name,shield[0].datum).is_err());
    assert!(material(&map,106,"different").is_err());
    assert!(material(&map,110,&rows[0].path).is_err());
    assert_eq!(crate::maps::hash_file(&map).unwrap(),sha);
}

// Compare every byte, keeping only one pair of blocks in memory. Hash the
// original during the same pass to detect any writes to the installed map.
fn check_copy(layout: &Layout, changes: &[Change], dest: &Path) {
    let mut source = File::open(&layout.source.path).unwrap();
    let mut copy = File::open(dest).unwrap();
    let size = source.metadata().unwrap().len() as usize;
    assert_eq!(copy.metadata().unwrap().len(), size as u64);
    let mut hash = Sha256::new();
    const BLOCK: usize = 256 * 1024;
    let (mut expected, mut actual) = (vec![0; BLOCK], vec![0; BLOCK]);
    for start in (0..size).step_by(BLOCK) {
        let n = BLOCK.min(size - start);
        source.read_exact(&mut expected[..n]).unwrap();
        copy.read_exact(&mut actual[..n]).unwrap();
        hash.update(&expected[..n]);
        for change in changes {
            let placement = &layout.objects[change.index];
            if let Some(&id)=change.pose.get(6){
                let at=placement.axis_offset(0)-8;
                if (start..start+n).contains(&at){
                    let slot=&mut expected[at-start..at-start+2];
                    assert_eq!(&*slot,&(placement.pose[6] as u16).to_le_bytes());
                    slot.copy_from_slice(&(id as u16).to_le_bytes());
                }
            }
            if let Some(&seconds) = change.pose.get(8) {
                let at = placement.axis_offset(0) + match placement.kind.as_str() {
                    "Vehicles" | "Weapons" => 120,
                    "Scenery" => 132,
                    "Crates" => 128,
                    "Equipment" => 92,
                    _ => panic!("Unexpected timer"),
                };
                if (start..start+n).contains(&at) {
                    let slot = &mut expected[at-start..at-start+2];
                    assert_eq!(&*slot, &(placement.pose[8] as i16).to_le_bytes());
                    slot.copy_from_slice(&(seconds as i16).to_le_bytes());
                }
            }
            for (axis, value) in change.pose.iter().take(6).chain(change.pose.get(7)).enumerate() {
                let at = placement.axis_offset(0) + 4 * axis;
                if (start..start + n).contains(&at) {
                    let slot = &mut expected[at - start..at - start + 4];
                    assert_eq!(&*slot, &placement.pose[if axis == 6 { 7 } else { axis }].to_le_bytes());
                    slot.copy_from_slice(&value.to_le_bytes());
                }
            }
        }
        assert!(
            expected[..n] == actual[..n],
            "Unexpected edit in block at {start}"
        );
    }
    assert_eq!(crate::hex_bytes(hash.finalize()), layout.sha);
}

#[test]
#[ignore = "Requires SPARK_MCC_PLACEMENT_ROOT and Guardian"]
fn installed_guardian_loadout() {
    let root = std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    let source = Source { path: root.join("halo3/maps/guardian.map"), member: None };
    let layout = edit_layout(source.clone()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("guardian.map");
    let profile = &layout.definitions[&0];
    let original: Vec<_> = profile.iter().map(|p| p.value).collect();
    assert_eq!(original[3], 0.);
    let index = |path: &str| layout.tags.iter().position(|s|s.ends_with(path)).unwrap() as f32;
    let mut pose = original.clone();
    pose[0] = index(r"\battle_rifle\battle_rifle");
    pose[3] = index(r"\magnum\magnum");
    pose[4..6].copy_from_slice(&[8., 40.]);
    pose[8..10].copy_from_slice(&[1., 2.]);
    // Guardian includes vehicles in its weapon palette. Validate the class
    // of each native row rather than inferring it from the palette title.
    let variant=|class:&str| profile.iter().enumerate().filter_map(|(i,p)|
        (p.label.starts_with("Palette · Variant weapons · ") && p.reference.as_deref()==Some(class)).then_some(i)
    ).collect::<Vec<_>>();
    let vehicles=variant("vehi");
    let weapons=variant("weap");
    assert_eq!((vehicles.len(),weapons.len()),(2,26));
    let mut wrong=original.clone();
    wrong[vehicles[0]]=original[weapons[0]];
    assert!(save(source.clone(),&layout.sha,&[Change{tag:true,index:0,pose:wrong}],&dest).is_err());
    assert!(!dest.exists());
    let other=weapons.iter().copied().find(|&i|pose[i]!=pose[weapons[0]]).unwrap();
    pose.swap(weapons[0],other);
    let saved = save(source.clone(), &layout.sha, &[Change{ tag:true,index:0,pose:pose.clone() }], &dest).unwrap();
    let reopened = edit_layout(saved.source).unwrap();
    assert_eq!(reopened.definitions[&0].iter().map(|p|p.value).collect::<Vec<_>>(), pose);
    let mut file = File::open(&dest).unwrap();
    let bytes = read(&mut file, dest.metadata().unwrap().len(), 97519356, 88).unwrap();
    assert_eq!(word(&bytes, 52), 0xebbf0a49);
    assert_eq!(word(&bytes, 60), u32::from_be_bytes(*b"weap"));
    assert_eq!(word(&bytes, 72), 0xeea30d2d);
    assert_eq!(layout.native_slots, reopened.native_slots);
    assert_eq!(reopened.native_slots[pose[0] as usize-1],0x0a49);
    assert_eq!(reopened.native_slots[pose[3] as usize-1],0x0d2d);
    assert_eq!(word(&bytes, 76), 8 + (40<<16));
    assert_eq!(word(&bytes, 80), 513);
    let restored = save(reopened.source, &reopened.sha, &[Change{tag:true,index:0,pose:original}],
        &dir.path().join("restored.map")).unwrap();
    assert_eq!(restored.sha,layout.sha);
    assert_eq!(crate::maps::hash_file(&source.path).unwrap(),layout.sha);
}

#[test]
#[ignore = "Requires SPARK_MCC_PLACEMENT_ROOT and Guardian"]
fn installed_guardian_rules() {
    let root = std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    let source = Source { path: root.join("halo3/maps/guardian.map"), member: None };
    let layout = edit_layout(source.clone()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("guardian.map");
    let mut changed=Vec::new();
    for (kind,stride) in [("Scenery",180),("Crates",176),("Vehicles",168),("Equipment",140),("Weapons",168)] {
        let Some((index,obj))=layout.objects.iter().enumerate().find(|(_,o)|o.kind==kind) else {
            assert_eq!(kind,"Vehicles"); continue;
        };
        let mut pose=obj.pose.clone();
        assert_eq!(pose.len(),24);
        pose[8..].copy_from_slice(&[9.,1.,2.,5.,-1.,1.,4.,3.,30.,1.,7.,2.,6.5,3.,4.,2.]);
        changed.push((Change{index,tag:false,pose},obj.axis_offset(0)+stride-60));
    }
    let (edits, offsets):(Vec<_>,Vec<_>)=changed.into_iter().unzip();
    let saved=save(source.clone(),&layout.sha,&edits,&dest).unwrap();
    let mut file=File::open(&dest).unwrap();
    let mut original=File::open(&source.path).unwrap();
    let size=file.metadata().unwrap().len();
    for (edit,at) in edits.iter().zip(offsets) {
        assert_eq!(saved.objects[edit.index].pose, edit.pose);
        let mut expected=read(&mut original,size,at as u64,52).unwrap();
        expected[..4].copy_from_slice(&2i32.to_le_bytes());
        expected[4]=5;
        expected[5] &= 0xfc;
        expected[6..11].copy_from_slice(&[1,0,255,1,4]);
        expected[11] |= 3;
        expected[12..19].copy_from_slice(&[9,0,30,0,1,2,7]);
        for (i,n) in [6.5f32,3.,4.,2.].iter().enumerate(){
            expected[32+i*4..36+i*4].copy_from_slice(&n.to_le_bytes());
        }
        assert_eq!(read(&mut file,size,at as u64,52).unwrap(),expected);
    }
    assert_eq!(crate::maps::hash_file(&source.path).unwrap(), layout.sha);
}

#[test]
#[ignore = "Requires SPARK_MCC_PLACEMENT_ROOT and Guardian"]
fn installed_guardian_timers() {
    let root = std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    let source = Source { path: root.join("halo3/maps/guardian.map"), member: None };
    let layout = edit_layout(source.clone()).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let dest = dir.path().join("guardian.map");
    let mut edits = vec![];
    for (name, original, seconds) in [(r"\powerups\",180.,7.),(r"\shotgun\",180.,19.),(r"\assault_rifle\",15.,0.)] {
        let (index, obj) = layout.objects.iter().enumerate()
            .find(|(_, o)| o.pose.len() >= 9 && o.label.contains(name) && o.pose[8] == original)
            .unwrap_or_else(|| panic!("Missing {name} timer"));
        let mut pose = obj.pose.clone();
        pose[8] = seconds;
        edits.push(Change { index, pose, tag:false });
    }
    for value in [-1., 1.5, 3601., f32::NAN] {
        let mut pose = edits[0].pose.clone();
        pose[8] = value;
        assert!(save(source.clone(), &layout.sha, &[Change {index:edits[0].index, pose, tag:false}], &dest).is_err());
        assert!(!dest.exists());
    }
    let result = save(source, &layout.sha, &edits, &dest).unwrap();
    let reopened = edit_layout(result.source).unwrap();
    for change in &edits {
        assert_eq!(reopened.objects[change.index].pose, change.pose);
    }
    check_copy(&layout, &edits, &dest);
}

#[test]
#[ignore = "Requires SPARK_MCC_PLACEMENT_ROOT with Halo 3 and ODST campaign maps"]
fn installed_campaign_starting_weapons() {
    let root = std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    for map in ["halo3/maps/010_jungle.map", "halo3odst/maps/sc100.map"] {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("campaign.map");
        let source = Source { path: root.join(map), member: None };
        let layout = edit_layout(source.clone()).unwrap();
        let original = &layout.definitions[&0];
        let count = if map.contains("sc100") { 16 } else { 13 };
        assert_eq!(original.iter().filter(|p| p.label.ends_with("Frag grenades")).count(), count);
        let mut values: Vec<_> = original.iter().map(|p| p.value).collect();
        values[1] = 20.;
        values[2] = 10.;
        let invalid = Change { index: 0, pose: values.clone(), tag: true };
        assert!(save(source.clone(), &layout.sha, &[invalid], &dest).is_err());
        assert!(!dest.exists());
        values.swap(0,3);
        values[1] = -1.;
        values[2] = 48.;
        values[6] = 0.25;
        values[original.iter().rposition(|p|p.label.starts_with("Profile ")).unwrap()] = 2.;
        let slot=original.iter().position(|p|p.label.starts_with("Palette · Scenery · ")).unwrap();
        let mut wrong:Vec<_>=original.iter().map(|p|p.value).collect();
        wrong[slot]=layout.tags.iter().position(|s|s.starts_with("weap · ")).unwrap() as f32;
        assert!(save(source.clone(), &layout.sha, &[Change{index:0,pose:wrong,tag:true}], &dest).is_err());
        assert!(!dest.exists());
        let replacement=layout.tags.iter().enumerate().find(|(i,s)|
            s.starts_with("scen · ") && *i!=original[slot].value as usize).unwrap().0;
        values[slot]=replacement as f32;
        // Exercise mixed reference families in the same native copy. Both
        // acoustic fields share a row, but must retain separate datum offsets.
        for (kind,class) in [("Characters","char"),("Decals","decs"),
            ("Sound environment","snde"),("Background sound","lsnd")] {
            let prefix=format!("Palette · {kind} · ");
            let i=original.iter().position(|p|p.label.starts_with(&prefix)).unwrap();
            assert_eq!(original[i].reference.as_deref(),Some(class));
            let target=layout.tags.iter().enumerate().find(|(j,s)|
                s.starts_with(&format!("{class} · ")) && *j!=values[i] as usize).unwrap().0;
            values[i]=target as f32;
        }
        if map.contains("sc100") {
            for empty in ["Scenery · 1","Scenery · 13","Scenery · 14","Equipment · 4"] {
                assert!(!original.iter().any(|p|p.label==format!("Palette · {empty}")));
            }
        }
        let mut pose = layout.objects[0].pose.clone();
        pose[0] += 0.25;
        let edits = [
            Change { index: 0, pose: values, tag: true },
            Change { index: 0, pose, tag: false },
        ];
        assert_ne!(original[0].value, original[3].value);
        let saved = save(source.clone(), &layout.sha, &edits, &dest).unwrap();
        let reopened = edit_layout(saved.source).unwrap();
        assert_eq!(reopened.objects[0].pose, edits[1].pose);
        let at=original[slot].offset as u64;
        let mut native=File::open(&dest).unwrap();
        let mut input=File::open(&source.path).unwrap();
        let before=read(&mut input,source.path.metadata().unwrap().len(),at-12,16).unwrap();
        let after=read(&mut native,dest.metadata().unwrap().len(),at-12,16).unwrap();
        assert_eq!(before[..12],after[..12]);
        assert_ne!(before[12..],after[12..]);
        assert_eq!(reopened.definitions[&0].iter().map(|f| f.value).collect::<Vec<_>>(), edits[0].pose);
        assert_eq!(crate::maps::hash_file(&source.path).unwrap(), layout.sha);
        eprintln!("{map} primary {}", reopened.tags[edits[0].pose[0] as usize]);
    }
}

#[test]
#[ignore = "Requires SPARK_MCC_PLACEMENT_ROOT with Halo 3 and ODST campaign maps"]
fn installed_campaign_gameplay_placements() {
    let root = std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    for map in ["halo3/maps/030_outskirts.map", "halo3odst/maps/sc140.map", "halo3odst/maps/sc100.map"] {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("campaign.map");
        let source = Source { path: root.join(map), member: None };
        let layout = edit_layout(source.clone()).unwrap_or_else(|e| panic!("{map}: {e}"));
        let mut edits = vec![];
        let (index, start) = layout.objects.iter().enumerate().find(|(_, o)| o.kind=="Player starts").unwrap();
        assert_eq!(start.pose.len(), 5);
        let mut pose = start.pose.clone();
        pose[0] += 0.125;
        pose[3] += 0.05;
        pose[4] -= 0.025;
        edits.push(Change { index, pose, tag: false });
        for kind in ["Vehicles", "Equipment", "Weapons"] {
            let Some((index, obj)) = layout.objects.iter().enumerate().find(|(_, o)| o.kind == kind) else {
                eprintln!("{map} no {kind}");
                continue;
            };
            let mut pose = obj.pose.clone();
            pose[0] += 0.25;
            if let Some((slot, name)) = layout.palettes[kind].iter().find(|(_, name)| !obj.label.starts_with(name)) {
                pose[6] = *slot as f32;
                eprintln!("{map} {kind} {} -> {name}", obj.label);
            } else {
                eprintln!("{map} {kind} moved {}", obj.label);
            }
            edits.push(Change { index, pose, tag: false });
        }
        assert!(!edits.is_empty());
        let saved = save(source, &layout.sha, &edits, &dest).unwrap();
        let reopened = edit_layout(saved.source).unwrap();
        for edit in &edits {
            assert_eq!(reopened.objects[edit.index].pose, edit.pose);
        }
        check_copy(&layout, &edits, &dest);
        if !map.ends_with("sc100.map") {
            assert!(edits.iter().any(|e| layout.objects[e.index].kind == "Vehicles"));
        }
    }
}

#[test]
#[ignore = "Requires SPARK_MCC_PLACEMENT_ROOT with installed Halo 3, ODST and Reach maps"]
fn installed_mcc_placement_copies() {
    let root = std::path::PathBuf::from(std::env::var_os("SPARK_MCC_PLACEMENT_ROOT").unwrap());
    for (map, game, scenery, crates) in [
        ("halo3/maps/salvation.map", "Halo 3", 73, 114),
        ("halo3odst/maps/c100.map", "Halo 3: ODST", 9, 0),
        ("haloreach/maps/20_sword_slayer.map", "Halo: Reach", 245, 98),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("placement-copy.map");
        let source = Source {
            path: root.join(map),
            member: None,
        };
        let layout = edit_layout(source.clone()).unwrap();
        assert_eq!(layout.game, format!("{game} · MCC"));
        assert_eq!(layout.objects.iter().filter(|o| o.kind == "Scenery").count(), scenery);
        assert_eq!(layout.objects.iter().filter(|o| o.kind == "Crates").count(), crates);
        for (i, object) in layout.objects.iter().enumerate() {
            if object.kind == "Player starts" {
                assert!(i >= scenery + crates);
                assert_eq!(object.pose.len(),5);
                continue;
            }
            if i < scenery + crates {
                assert_eq!(object.kind, if i < scenery { "Scenery" } else { "Crates" });
            } else {
                assert_ne!(game, "Halo: Reach");
                assert!(matches!(object.kind.as_str(), "Weapons" | "Equipment" | "Vehicles"));
            }
            assert_eq!(object.pose.len(), if layout.multiplayer.is_some(){9+MULTIPLAYER.len()} else if matches!(object.kind.as_str(), "Equipment" | "Weapons") { 9 } else { 8 });
            assert!(layout.palettes[&object.kind].iter().any(|(id,name)|
                *id as f32==object.pose[6]&&object.label.starts_with(name)));
        }
        let moved = |index: usize| {
            let mut pose = layout.objects[index].pose.clone();
            for v in &mut pose[..6] {
                *v += if *v > 0.0 { -0.125 } else { 0.125 };
            }
            pose[7] = if pose[7] == 1.25 { 0.75 } else { 1.25 };
            Change {
                tag: false,
                index,
                pose,
            }
        };
        let mut changes = vec![moved(0), moved(scenery + crates - 1)];
        for kind in ["Vehicles", "Equipment", "Weapons"] {
            if let Some(index) = layout.objects.iter().position(|o| o.kind == kind) {
                changes.push(moved(index));
            }
        }
        for change in &mut changes {
            let obj=&layout.objects[change.index];
            let options=&layout.palettes[&obj.kind];
            if let Some((slot,name))=options.iter().find(|(id,name)|*id as f32!=obj.pose[6]&&!obj.label.starts_with(name)) {
                change.pose[6]=*slot as f32;
                eprintln!("{game} {} {} -> {name}",obj.kind,obj.label);
            }else{
                eprintln!("{game} {} has no different asset at this placement",obj.kind);
            }
        }
        if game=="Halo 3" {
            assert!(changes[..2].iter().all(|c|c.pose[6]!=layout.objects[c.index].pose[6]));
        }
        // All three use the same save guards. Limit extra full-file hashes to one map.
        if game == "Halo 3" {
            let reject = |sha: &str, edits: &[Change]| {
                assert!(save(source.clone(), sha, edits, &dest).is_err());
                assert!(!dest.exists());
            };
            reject(&"0".repeat(64), &changes);
            reject(
                &layout.sha,
                &[Change {
                    tag: true,
                    ..moved(0)
                }],
            );
            reject(
                &layout.sha,
                &[Change {
                    pose: vec![f32::NAN; 6],
                    ..moved(0)
                }],
            );
            reject(&layout.sha, &[moved(0), moved(0)]);
            for invalid in [-1., f32::NAN, f32::INFINITY] {
                let mut edit = moved(0);
                edit.pose[7] = invalid;
                reject(&layout.sha, &[edit]);
            }
            for invalid in [-1.,0.5,32768.,f32::NAN] {
                let mut edit=moved(0);
                edit.pose[6]=invalid;
                reject(&layout.sha,&[edit]);
            }
        }
        let saved = save(source.clone(), &layout.sha, &changes, &dest).unwrap();
        assert_eq!(saved.source.path, dest);
        assert_ne!(saved.sha, layout.sha);
        assert!(save(source, &layout.sha, &[moved(1)], &dest).is_err());
        let reopened = edit_layout(saved.source).unwrap();
        assert_eq!(reopened.sha, saved.sha);
        eprintln!("{game} source {} saved {}",layout.sha,reopened.sha);
        assert_eq!(reopened.game, layout.game);
        assert_eq!(reopened.scenario, layout.scenario);
        assert_eq!(reopened.objects.len(), layout.objects.len());
        for edit in &changes {
            assert_eq!(reopened.objects[edit.index].pose, edit.pose);
        }
        check_copy(&layout, &changes, &dest);
    }
}
