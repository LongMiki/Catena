#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::PathBuf;
use std::io::{Read,Write};
use tauri::ipc::{Request,InvokeBody,Response};

const LIMIT: usize = 256 * 1024 * 1024;

fn launch_path() -> Option<PathBuf> {
    let path = PathBuf::from(std::env::args_os().nth(1)?);
    (path.is_absolute() && path.extension()?.to_str()?.eq_ignore_ascii_case("catena")).then_some(path)
}

#[tauri::command]
fn launch_name() -> Option<String> {
    Some(launch_path()?.file_name()?.to_string_lossy().into_owned())
}

// No caller-controlled filesystem path, and only the file opened by the shell.
#[tauri::command]
fn read_launch_file() -> Result<Response,String> {
    let path = launch_path().ok_or("未选择项目")?;
    let file = std::fs::File::open(path).map_err(|_|"无法打开项目文件")?;
    if !file.metadata().map_err(|_|"无法读取项目文件")?.is_file(){ return Err("请选择普通文件".into()); }
    let mut data=Vec::new();
    file.take((LIMIT+1) as u64).read_to_end(&mut data).map_err(|_|"无法读取项目文件")?;
    if data.len()>LIMIT { return Err("项目文件超过 256 MB".into()); }
    Ok(Response::new(data))
}

#[tauri::command]
async fn save_project(request: Request<'_>) -> Result<bool,String> {
    let InvokeBody::Raw(data)=request.body() else {return Err("项目数据格式错误".into())};
    if data.len()>LIMIT || !data.starts_with(b"PK\x03\x04"){return Err("项目数据无效或超过 256 MB".into());}
    let Some(file)=rfd::AsyncFileDialog::new().add_filter("Catena", &["catena"]).set_file_name("Catena.catena").save_file().await else {return Ok(false)};
    let path=file.path();
    if !path.extension().and_then(|e|e.to_str()).is_some_and(|e|e.eq_ignore_ascii_case("catena")){return Err("请使用 .catena 扩展名".into());}
    let mut temp=tempfile::NamedTempFile::new_in(path.parent().ok_or("目录无效")?).map_err(|_|"无法创建临时文件")?;
    temp.write_all(data).and_then(|_|temp.as_file().sync_all()).map_err(|_|"写入失败，原文件未改动")?;
    temp.persist(path).map_err(|_|"保存失败，请检查文件权限")?;
    Ok(true)
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![launch_name,read_launch_file,save_project])
        .run(tauri::generate_context!())
        .expect("Failed to launch Catena");
}
