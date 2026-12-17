// Rust 这一侧：只做文件读写、建目录、记资料库位置、用系统程序打开文件。
// 所有写操作都是「先写临时文件，再改名」，断电或崩溃不会留下半个文件。
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager};

fn temp_beside(path: &Path) -> PathBuf {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "jietiban".into());
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let temp = format!(".{}.{}.tmp", name, stamp);
    match path.parent() {
        Some(dir) => dir.join(temp),
        None => PathBuf::from(temp),
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("建不了文件夹：{e}"))?;
    }
    let temp = temp_beside(path);
    {
        let mut file = fs::File::create(&temp).map_err(|e| format!("建不了临时文件：{e}"))?;
        file.write_all(bytes).map_err(|e| format!("写不进去：{e}"))?;
        file.sync_all().map_err(|e| format!("存盘失败：{e}"))?;
    }
    // Windows 上目标已存在时 rename 会失败，先删掉再改名。
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("替换旧文件失败：{e}"))?;
    }
    fs::rename(&temp, path).map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("改名失败：{e}")
    })
}

fn app_state_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("找不到配置目录：{e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("建不了配置目录：{e}"))?;
    Ok(dir.join("app-state.json"))
}

#[tauri::command]
fn read_binary(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("读不了这个文件：{e}"))?;
    Ok(B64.encode(bytes))
}

#[tauri::command]
fn write_binary_atomic(path: String, contents: String) -> Result<(), String> {
    let bytes = B64.decode(contents).map_err(|e| format!("内容不是有效的二进制：{e}"))?;
    write_atomic(Path::new(&path), &bytes)
}

#[tauri::command]
fn read_text(path: String) -> Result<Option<String>, String> {
    match fs::read(&path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).to_string())),
        Err(ref e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("读不了这个文件：{e}")),
    }
}

#[tauri::command]
fn write_text_atomic(path: String, contents: String) -> Result<(), String> {
    write_atomic(Path::new(&path), contents.as_bytes())
}

#[tauri::command]
fn ensure_dir(path: String) -> Result<(), String> {
    fs::create_dir_all(&path).map_err(|e| format!("建不了文件夹：{e}"))
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

/// 文件的大小和最后修改时间（毫秒）。文件不在了返回 None。
/// 「保存前先对一眼」用这个：打开时记一份，写盘前再读一份，两边不一样就是被别人改过了。
#[tauri::command]
fn file_meta(path: String) -> Option<(u64, u64)> {
    let meta = fs::metadata(&path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let mtime = meta.modified().ok()?;
    let ms = mtime
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Some((meta.len(), ms))
}

/// 复制一份文件（自动备份用）。走「临时文件 + 改名」，复制到一半断电不会留下半个备份。
#[tauri::command]
fn copy_file(from: String, to: String) -> Result<(), String> {
    let src = Path::new(&from);
    if !src.is_file() {
        return Err(format!("要备份的文件不在了：{from}"));
    }
    let dst = Path::new(&to);
    if let Some(dir) = dst.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("建不了文件夹：{e}"))?;
    }
    let temp = temp_beside(dst);
    fs::copy(src, &temp).map_err(|e| format!("复制不出备份：{e}"))?;
    if dst.exists() {
        if let Err(e) = fs::remove_file(dst) {
            // 盖不掉旧备份就把临时文件收掉，别在老师的文件夹里留一个几十 MB 的 .tmp。
            let _ = fs::remove_file(&temp);
            return Err(format!("替换旧备份失败：{e}"));
        }
    }
    fs::rename(&temp, dst).map_err(|e| {
        let _ = fs::remove_file(&temp);
        format!("备份改名失败：{e}")
    })
}

/// 删掉一个文件。本来就不在也算成功（备份清理不该因为少了个文件就报错）。
#[tauri::command]
fn remove_file_quiet(path: String) -> Result<(), String> {
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(ref e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("删不掉这个文件：{e}")),
    }
}

/// 列出这个文件夹里的「*.解题板备份.pdf」：名字、字节数、修改时间（毫秒）。
/// 只认这个后缀，别的文件一个都不碰。
#[tauri::command]
fn list_backups(dir: String) -> Vec<(String, u64, u64)> {
    let base = Path::new(&dir);
    let mut out = Vec::new();
    let entries = match fs::read_dir(base) {
        Ok(list) => list,
        Err(_) => return out,
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.ends_with(".解题板备份.pdf") {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) if m.is_file() => m,
            _ => continue,
        };
        let ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        out.push((name, meta.len(), ms));
    }
    out
}

/// 只认「.<名字>.<纯数字>.tmp」这个形状：那是写盘时留下的临时文件。
/// 别的文件（卷子、笔迹、图片、缩略图）一个都不碰。
fn is_temp_leftover(name: &str) -> bool {
    let core = match name.strip_prefix('.').and_then(|rest| rest.strip_suffix(".tmp")) {
        Some(core) => core,
        None => return false,
    };
    match core.rsplit_once('.') {
        Some((head, tail)) => !head.is_empty() && !tail.is_empty() && tail.chars().all(|c| c.is_ascii_digit()),
        None => false,
    }
}

/// 打开一份文档时顺手清掉它目录里写盘没写完留下的临时文件；删不掉的跳过，不报错。
#[tauri::command]
fn sweep_temp(dir: String) -> Result<Vec<String>, String> {
    let base = Path::new(&dir);
    if !base.is_dir() {
        return Ok(Vec::new());
    }
    let mut gone = Vec::new();
    let entries = match fs::read_dir(base) {
        Ok(list) => list,
        Err(_) => return Ok(gone),
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !is_temp_leftover(&name) {
            continue;
        }
        let full = entry.path();
        if full.is_file() && fs::remove_file(&full).is_ok() {
            gone.push(name);
        }
    }
    Ok(gone)
}

/// 启动时命令行里带的 PDF 路径：`jietiban.exe 某份.pdf`，或者把文件拖到程序图标上。
/// 只认以 .pdf 结尾、且不是 `--` 开头的参数；exe 自己的路径在第 0 位，跳过。
/// 命令行带进来的东西一律当成「想打开的文件」，不当开关用。
/// 从命令行参数里挑出 PDF。
/// 双击文件关联传进来的路径可能带着引号（`"C:\a b.pdf"`），先剥掉再判断，
/// 不然「路径带空格」这一种会被静默丢掉。启动时读参数、第二个实例转发，两处共用这一套。
fn pdf_paths_from_argv(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .map(|arg| arg.trim().trim_matches('"').to_string())
        .filter(|arg| !arg.starts_with("--"))
        .filter(|arg| arg.to_lowercase().ends_with(".pdf"))
        .collect()
}

#[tauri::command]
fn startup_files() -> Vec<String> {
    let args: Vec<String> = std::env::args().collect();
    pdf_paths_from_argv(&args)
}

/// 默认资料库：我的文档\解题板
#[tauri::command]
fn default_library_dir(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .document_dir()
        .map_err(|e| format!("找不到我的文档：{e}"))?
        .join("解题板");
    fs::create_dir_all(&dir).map_err(|e| format!("建不了资料库：{e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn open_in_system(path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(all(unix, not(target_os = "macos")))]
    let program = "xdg-open";

    std::process::Command::new(program)
        .arg(&path)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("打不开：{e}"))
}

/// 前端传过来的标题里的危险字符去掉，剩下一个能当文件名的名字。
fn safe_name(title: &str) -> String {
    let safe: String = title
        .chars()
        .filter(|c| !c.is_control() && !"/\\:*?\"<>|".contains(*c))
        .collect();
    if safe.trim().is_empty() {
        "解题板".to_string()
    } else {
        safe
    }
}

fn stamp_millis() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// 拼一段 JSON 字符串值（命令字符串里有反斜杠和引号，必须转义）。
fn json_escape(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() + 2);
    out.push('"');
    for ch in raw.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// 一组 ShellExecuteW 返回值拼成 `{"print":31,"printto":31}`。
fn tries_json(tries: &[(&str, isize)]) -> String {
    let mut out = String::from("{");
    for (i, (verb, code)) in tries.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str(&format!("\"{}\":{}", verb, code));
    }
    out.push('}');
    out
}

/// 一组 ShellExecuteW 返回值拼成给人看的一句话：`print=31、printto=31、open=42`。
fn tries_text(tries: &[(&str, isize)]) -> String {
    tries
        .iter()
        .map(|(verb, code)| format!("{verb}={code}"))
        .collect::<Vec<_>>()
        .join("、")
}

/// 按扩展名问系统：这个动作登记给了谁。只查登记表，不启动任何程序。
/// 返回 (HRESULT, 命令字符串)；HRESULT 为 0 才表示查到了。
#[cfg(target_os = "windows")]
fn assoc_command(ext: &str, verb: &str) -> (i32, String) {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "shlwapi")]
    extern "system" {
        fn AssocQueryStringW(
            flags: u32,
            str_kind: u32,
            assoc: *const u16,
            extra: *const u16,
            out: *mut u16,
            out_len: *mut u32,
        ) -> i32;
    }
    fn wide(text: &str) -> Vec<u16> {
        std::ffi::OsStr::new(text)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }
    // ASSOCSTR_COMMAND = 1，ASSOCF_NONE = 0。
    const ASSOCSTR_COMMAND: u32 = 1;
    let assoc = wide(ext);
    let extra = wide(verb);
    let mut buf = [0u16; 2048];
    let mut len: u32 = buf.len() as u32;
    let hr = unsafe {
        AssocQueryStringW(
            0,
            ASSOCSTR_COMMAND,
            assoc.as_ptr(),
            extra.as_ptr(),
            buf.as_mut_ptr(),
            &mut len,
        )
    };
    let command = if hr == 0 && len > 0 {
        let take = (len as usize).min(buf.len()).saturating_sub(1);
        String::from_utf16_lossy(&buf[..take])
    } else {
        String::new()
    };
    (hr, command)
}

/// 用系统登记的动词打开一个文件。返回值大于 32 才算成功（小于等于 32 是错误码）。
#[cfg(target_os = "windows")]
fn shell_execute(verb: &str, file: &Path) -> isize {
    use std::os::windows::ffi::OsStrExt;
    #[link(name = "shell32")]
    extern "system" {
        fn ShellExecuteW(
            hwnd: *mut core::ffi::c_void,
            operation: *const u16,
            file: *const u16,
            parameters: *const u16,
            directory: *const u16,
            show: i32,
        ) -> isize;
    }
    fn wide(text: &std::ffi::OsStr) -> Vec<u16> {
        text.encode_wide().chain(std::iter::once(0)).collect()
    }
    let op = wide(std::ffi::OsStr::new(verb));
    let path = wide(file.as_os_str());
    unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            path.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            1,
        )
    }
}

/// 一份最小的单页 PDF，只在动词探测要用、又没给内容的时候垫一下。
const MINIMAL_PDF: &[u8] = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";

/// 问这台机器给 .pdf 登记了哪些动词（print / printto / open）。
/// 平时只查登记表，不启动任何程序；`probe` 为 true 时才真的调一次 ShellExecuteW，
/// 把原始返回值一起带回来——注意那一下 `open` 会真的把 PDF 打开。
#[tauri::command]
fn print_verbs(probe: Option<bool>, contents: Option<String>) -> String {
    #[cfg(target_os = "windows")]
    {
        let mut json = String::from("{\"platform\":\"windows\"");
        for verb in ["print", "printto", "open"] {
            let (hr, command) = assoc_command(".pdf", verb);
            json.push_str(&format!(
                ",\"{}\":{{\"verb\":\"{}\",\"hr\":\"0x{:08X}\",\"ok\":{},\"command\":{}}}",
                verb,
                verb,
                hr as u32,
                hr == 0,
                json_escape(&command)
            ));
        }
        if probe.unwrap_or(false) {
            let file = std::env::temp_dir().join(format!("解题板-动词探测-{}.pdf", stamp_millis()));
            let written = match contents.as_deref() {
                Some(b64) => B64
                    .decode(b64)
                    .map_err(|e| e.to_string())
                    .and_then(|bytes| fs::write(&file, &bytes).map_err(|e| e.to_string())),
                None => fs::write(&file, MINIMAL_PDF).map_err(|e| e.to_string()),
            };
            let mut tries: Vec<(&str, isize)> = Vec::new();
            for verb in ["print", "printto", "open"] {
                if written.is_ok() {
                    tries.push((verb, shell_execute(verb, &file)));
                }
            }
            json.push_str(",\"shell\":");
            json.push_str(&tries_json(&tries));
            json.push_str(&format!(
                ",\"probeFile\":{},\"probeError\":{}",
                json_escape(&file.to_string_lossy()),
                match &written {
                    Ok(()) => "null".to_string(),
                    Err(e) => json_escape(e),
                }
            ));
        }
        json.push('}');
        return json;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = probe;
        let _ = contents;
        "{\"platform\":\"other\",\"print\":{\"verb\":\"print\",\"hr\":\"0x00000000\",\"ok\":true,\"command\":\"open\"},\"printto\":{\"verb\":\"printto\",\"hr\":\"0x00000000\",\"ok\":true,\"command\":\"open\"},\"open\":{\"verb\":\"open\",\"hr\":\"0x00000000\",\"ok\":true,\"command\":\"open\"}}".to_string()
    }
}

/// 把前端生成的矢量 PDF 写到临时文件，再交给系统去打印。
/// 顺序是 print → printto；两个都失败就退回 open（在阅读器里打开，让老师按 Ctrl+P），
/// 这样点下去一定看得见反应，绝不把「交不出去」说成「生成失败」。
/// 份数、双面、选哪台机器都在系统对话框里，我们不碰。
#[tauri::command]
fn print_pdf(contents: String, title: String) -> Result<String, String> {
    let bytes = B64.decode(contents).map_err(|e| format!("内容不是有效的二进制：{e}"))?;
    let file = std::env::temp_dir().join(format!(
        "{}-打印-{}.pdf",
        safe_name(&title),
        stamp_millis()
    ));
    fs::write(&file, &bytes).map_err(|e| format!("打印临时文件写不进去：{e}"))?;

    #[cfg(target_os = "windows")]
    {
        let mut tries: Vec<(&str, isize)> = Vec::new();
        let printed = shell_execute("print", &file);
        tries.push(("print", printed));
        if printed > 32 {
            return Ok(format!(
                "{{\"channel\":\"print\",\"file\":{},\"tries\":{}}}",
                json_escape(&file.to_string_lossy()),
                tries_json(&tries)
            ));
        }
        let printed_to = shell_execute("printto", &file);
        tries.push(("printto", printed_to));
        if printed_to > 32 {
            return Ok(format!(
                "{{\"channel\":\"printto\",\"file\":{},\"tries\":{}}}",
                json_escape(&file.to_string_lossy()),
                tries_json(&tries)
            ));
        }
        let opened = shell_execute("open", &file);
        tries.push(("open", opened));
        if opened > 32 {
            return Ok(format!(
                "{{\"channel\":\"open\",\"file\":{},\"tries\":{}}}",
                json_escape(&file.to_string_lossy()),
                tries_json(&tries)
            ));
        }
        // 最后一条路：让资源管理器用关联程序打开它。这个 API 不报成败，尽力而为。
        if std::process::Command::new("explorer").arg(&file).spawn().is_ok() {
            return Ok(format!(
                "{{\"channel\":\"explorer\",\"file\":{},\"tries\":{}}}",
                json_escape(&file.to_string_lossy()),
                tries_json(&tries)
            ));
        }
        return Err(format!(
            "系统没有接住这份 PDF。ShellExecuteW 返回值：{}（31 表示系统没登记这个动作，42 表示文件或程序没找到）。",
            tries_text(&tries)
        ));
    }

    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("open")
            .arg(&file)
            .spawn()
            .map(|_| format!("{{\"channel\":\"open\",\"file\":{},\"tries\":{{}}}}", json_escape(&file.to_string_lossy())))
            .map_err(|e| format!("打不开打印程序：{e}"))
    }
}

#[tauri::command]
fn read_app_state(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let file = app_state_file(&app)?;
    match fs::read(&file) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).to_string())),
        Err(ref e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("读不了配置：{e}")),
    }
}

#[tauri::command]
fn write_app_state(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let file = app_state_file(&app)?;
    write_atomic(&file, contents.as_bytes())
}

/// 兜底退出。
/// 前端点「不保存/保存并关闭」后会先试 `window.close()`；Tauri 的窗口操作受 ACL 管，
/// 权限没配全就会静默失败（0.20.0–0.20.3 就是这样：关窗口的提醒弹出来了，
/// 选完却关不掉）。自定义命令不走 ACL，所以留这一条做保险。
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    app.exit(0);
}

pub fn run() {
    // 单实例必须第一个注册：第二个进程在「建窗口之前」就把参数交给已经开着的那个，
    // 然后自己退出——不闪窗、不抢焦点、也不会跟旧的抢 9223 调试口。
    //
    // JTB_ALLOW_MULTI=1 时整体跳过：改前/改后两版要同时跑、或者上一个实例没杀干净时，
    // 没有这个逃生口，新起的那个会「静默退出」，看着就像程序起不来。
    let mut builder = tauri::Builder::default();
    if std::env::var("JTB_ALLOW_MULTI").is_err() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let files = pdf_paths_from_argv(&argv);
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            if !files.is_empty() {
                // 交给前端：走和「打开文件」同一条路，同一窗口新开一个标签。
                let _ = app.emit("open-paths", files);
            }
        }));
    }

    builder
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_binary,
            write_binary_atomic,
            read_text,
            write_text_atomic,
            ensure_dir,
            path_exists,
            file_meta,
            copy_file,
            remove_file_quiet,
            list_backups,
            sweep_temp,
            startup_files,
            default_library_dir,
            open_in_system,
            print_pdf,
            print_verbs,
            read_app_state,
            write_app_state,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("解题板启动失败");
}
