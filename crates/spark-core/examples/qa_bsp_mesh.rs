//! Owner-run BSP topology inspection; no game files are modified.
use spark_core::{maps,Result};
use std::{collections::BTreeMap,path::Path};
fn main()->Result<()>{
 let args:Vec<_>=std::env::args().skip(1).collect();
 if args.first().is_some_and(|arg| arg == "--control-wall") {
  if args.len() != 7 {
   return spark_core::invalid("qa_bsp_mesh --control-wall <owned.map> <control tag path> <x> <y> <z> <yaw degrees>");
  }
  let path = Path::new(&args[1]);
  let map = maps::inspect_map(path, None)?;
  let mut tags = map.tags.iter().filter(|tag| tag.class == "ctrl" && !tag.external &&
      tag.path.replace('\\', "/").eq_ignore_ascii_case(&args[2].replace('\\', "/")));
  let Some(tag) = tags.next().filter(|_| tags.next().is_none()) else {
   return spark_core::invalid("Native control path is missing or ambiguous");
  };
  let number = |i: usize| args[i].parse::<f32>()
      .map_err(|_| spark_core::SparkError::Invalid("Wall review needs numeric coordinates".into()));
  let review = maps::bsp_control_wall_mount(path, &map, tag.id,
      [number(3)?, number(4)?, number(5)?], number(6)?.to_radians())?;
  println!("{}", serde_json::json!({ "sourceSha256": map.sha256, "review": review }));
  return Ok(());
 }
 if args.first().is_some_and(|arg| arg == "--translate-bsp-extraction-input" || arg == "--translate-retained-bsp-extraction-input") {
  use std::io::Write;
  let retained = args[0] == "--translate-retained-bsp-extraction-input";
  if args.len() != 6 + usize::from(retained) {
   return spark_core::invalid("Usage: --translate-bsp-extraction-input <source.map> <fresh output.map> <x> <y> <z>, or --translate-retained-bsp-extraction-input <source.map> <fresh output.map> <slot> <x> <y> <z>");
  }
  let source = Path::new(&args[1]);
  let output = Path::new(&args[2]);
  let number = |index: usize| args[index + usize::from(retained)].parse::<f64>()
   .map_err(|_| spark_core::SparkError::Invalid("BSP translation requires three numbers".into()));
  let translation = [number(3)?, number(4)?, number(5)?];
  let map = maps::inspect_map(source, source.parent())?;
  let (bytes, receipt) = if retained {
   let slot = args[3].parse::<usize>().map_err(|_| spark_core::SparkError::Invalid("Expected a native BSP slot".into()))?;
   maps::translate_retained_bsp_extraction_input(source, &map, slot, translation)?
  } else {
   maps::translate_bsp_extraction_input(source, &map, translation)?
  };
  spark_core::reject_links(output)?;
  std::fs::OpenOptions::new().create_new(true).write(true).open(output)?.write_all(&bytes)?;
  println!("{}", serde_json::to_string(&receipt)?);
  return Ok(());
 }
 if args.first().is_some_and(|arg| arg == "--scenery-bsp-mask") {
  if args.len() != 3 {
   return spark_core::invalid("qa_bsp_mesh --scenery-bsp-mask <owned.map> <Scenery-index>");
  }
  let path = Path::new(&args[1]);
  let map = maps::inspect_map(path, path.parent())?;
  let id = &args[2];
  let mask = maps::compiled_scenery_bsp_mask(path, &map, id)?;
  println!("{}", serde_json::json!({"sourceSha256":map.sha256,"objectId":id,"bspMask":mask}));
  return Ok(());
 }
 if args.first().is_some_and(|arg| arg == "--ground-points") {
  if args.len() < 5 || (args.len() - 2) % 3 != 0 {
   return spark_core::invalid("qa_bsp_mesh --ground-points <owned.map> <x> <y> <z> [<x> <y> <z> ...]");
  }
  let path=Path::new(&args[1]);
  let map=maps::inspect_map(path,path.parent())?;
  let number = |text: &str| text.parse::<f32>()
   .map_err(|_| spark_core::SparkError::Invalid("Ground review needs numeric coordinates".into()));
  let points=args[2..].chunks_exact(3).map(|p| Ok([number(&p[0])?,number(&p[1])?,number(&p[2])?]))
   .collect::<Result<Vec<_>>>()?;
  let review=maps::bsp_geometry_review(path,&map,&points,Some(12.),None,None)?;
  println!("{}",serde_json::json!({"sourceSha256":map.sha256,"review":review}));
  return Ok(());
 }
 if args.first().is_some_and(|arg| arg == "--bsp-lightmaps") {
  if args.len() != 3 { return spark_core::invalid("qa_bsp_mesh --bsp-lightmaps <owned.map> <BSP slot>"); }
  let source = Path::new(&args[1]);
  let slot = args[2].parse::<usize>().map_err(|_| spark_core::SparkError::Invalid("Invalid BSP slot".into()))?;
  let map = maps::inspect_map(source, None)?;
  let render = map.render_mesh.as_ref().ok_or_else(|| spark_core::SparkError::Invalid("Native render geometry is unavailable".into()))?;
  let pages: std::collections::BTreeSet<_> = render.material_ranges.iter().filter(|range| range.bsp_index == slot && range.has_lightmap_uvs)
   .filter_map(|range| range.lightmap_bitmap_tag_id.zip(usize::try_from(range.lightmap_page).ok())).collect();
  if pages.is_empty() || pages.len() > 8 {
   return spark_core::invalid("The requested BSP must have 1–8 independently readable lightmap pages");
  }
  let previews = pages.into_iter().map(|(tag, image)|
   spark_core::bitmap_preview::preview_owned_bitmap(source, &map.sha256, &map, tag, image)
    .map(|preview| serde_json::json!({
     "page": image, "width": preview.width, "height": preview.height, "dds_base64": preview.dds_base64,
    }))
  ).collect::<Result<Vec<_>>>()?;
  println!("{}", serde_json::to_string(&previews)?);
  return Ok(());
 }
 if args.first().is_some_and(|arg| arg == "--flight-recordings") {
  if args.len() != 2 {
   return spark_core::invalid("qa_bsp_mesh --flight-recordings <owned.map>");
  }
  let file = Path::new(&args[1]);
  let inspection = maps::inspect_map(file, None)?;
  let recordings = maps::scenario_recording_readback(file, &inspection)?;
  println!("{}", serde_json::json!({"sourceSha256":inspection.sha256,"recordings":recordings}));
  return Ok(());
 }
 if args.first().is_some_and(|arg| arg == "--flight-route") {
  if !matches!(args.len(), 3 | 6) {
   return spark_core::invalid("qa_bsp_mesh --flight-route <owned.map> <command-list> [start-x start-y start-z]");
  }
  let file = Path::new(&args[1]);
  let inspection = maps::inspect_map(file, None)?;
  let routes = maps::scenario_command_readback(file, &inspection)?;
  let mut matches = routes.iter().filter(|route| route.name == args[2]);
  let route = match (matches.next(), matches.next()) {
   (Some(route), None) => route,
   _ => return spark_core::invalid("The map must have one command list with the requested name"),
  };
  let origin = if args.len() == 6 {
   let parse = |index: usize| args[index].parse::<f32>().map_err(|_| {
    spark_core::SparkError::Invalid("Flight start needs three numeric coordinates".into())
   });
   Some([parse(3)?, parse(4)?, parse(5)?])
  } else {
   None
  };
  let review = maps::bsp_geometry_review(file, &inspection, &route.points, None, Some(route), origin)?;
  if maps::hash_file(file)? != inspection.sha256 {
   return spark_core::invalid("Compiled map changed during flight review");
  }
  println!("{}", serde_json::json!({
   "sourceSha256": inspection.sha256,
   "scenario": inspection.scenario_path,
   "commandList": route.name,
   "review": review,
  }));
  return Ok(());
 }
 if args.first().is_some_and(|arg|arg=="--export-collision") {
  if args.len()<3||args.len()%2!=1 {return spark_core::invalid("qa_bsp_mesh --export-collision <owned.map> <fresh.json> [...]");}
  for pair in args[1..].chunks_exact(2){
  let file=Path::new(&pair[0]);let out=Path::new(&pair[1]);
  let before=maps::hash_file(file)?;let i=maps::inspect_map(file,file.parent())?;
  let mesh=&i.mesh;
  if before!=i.sha256||maps::hash_file(file)?!=before {return spark_core::invalid("Source changed during collision survey");}
  let report=serde_json::json!({"sourceSha256":before,"scenario":i.scenario_path,"mesh":mesh,"renderMesh":i.render_mesh,"tags":i.tags.iter().filter(|t|t.class=="senv").map(|t|serde_json::json!({"id":t.id,"path":t.path,"references":t.references})).collect::<Vec<_>>()});
  spark_core::project::atomic_write(out,&serde_json::to_vec(&report)?,false)?;
  println!("{}",serde_json::json!({"sourceSha256":before,"collision":stats(&mesh),"sourceUnchanged":true}));}return Ok(());
 }
 for file in args{
  let i=maps::inspect_map(Path::new(&file),Path::new(&file).parent())?;
  println!("{}",serde_json::json!({"scenario":i.scenario_path,"sha256":i.sha256,"collision":stats(&i.mesh),"render":i.render_mesh.as_ref().map(stats)}));
 }
 Ok(())
}
fn stats(mesh:&maps::MeshData)->serde_json::Value{
 let mut parts=vec![];
 for p in &mesh.parts{
  let mut edges:BTreeMap<([i64;3],[i64;3]),(usize,i32)>=BTreeMap::new();let mut volume=0.;let mut min=[f64::INFINITY;3];let mut max=[f64::NEG_INFINITY;3];
  for t in mesh.indices[p.index_start..p.index_start+p.index_count].chunks_exact(3){let v:Vec<[f64;3]>=t.iter().map(|i|std::array::from_fn(|k|mesh.positions[*i as usize*3+k] as f64)).collect();for x in &v{for k in 0..3{min[k]=min[k].min(x[k]);max[k]=max[k].max(x[k]);}}volume+=(v[0][0]*(v[1][1]*v[2][2]-v[1][2]*v[2][1])+v[0][1]*(v[1][2]*v[2][0]-v[1][0]*v[2][2])+v[0][2]*(v[1][0]*v[2][1]-v[1][1]*v[2][0]))/6.;let q:Vec<[i64;3]>=v.iter().map(|p|p.map(|x|(x*100000.).round() as i64)).collect();for e in 0..3{let(a,b)=(q[e],q[(e+1)%3]);let(key,direction)=if a<b{((a,b),1)}else{((b,a),-1)};let n=edges.entry(key).or_default();n.0+=1;n.1+=direction;}}
  parts.push(serde_json::json!({"name":p.name,"triangles":p.index_count/3,"volume":volume,"bounds":[min,max],"openEdges":edges.values().filter(|v|v.0==1).count(),"nonManifold":edges.values().filter(|v|v.0!=2||v.1!=0).count()}));
 }
 serde_json::json!({"vertices":mesh.positions.len()/3,"triangles":mesh.indices.len()/3,"parts":parts,"materialRanges":mesh.material_ranges.len()})
}
