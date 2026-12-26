// Khai báo command của app, để mỗi command chỉ gọi được khi một capability cho phép.
// Xem capabilities/main.json.
const COMMANDS: &[&str] = &[
    "app_state",
    "library_check_path",
    "library_create",
    "library_open",
    "folder_pick",
    "window_backdrop",
    "home_get",
    "books_list",
    "book_get",
    "book_create",
    "book_update",
    "book_set_cover",
    "cover_pick",
    "tags_list",
    "tag_rename",
    "tag_delete",
    "section_create",
    "section_rename",
    "sections_reorder",
    "section_delete",
    "import_begin",
    "import_layout",
    "import_commit",
    "import_cancel",
    "import_pick",
    "settings_get",
    "settings_update",
    "document_open",
    "sheet_rows",
    "reading_save",
    "reading_set_status",
    "reading_set_view",
    "bookmark_add",
    "bookmark_update",
    "bookmark_delete",
    "bookmark_restore",
    "link_open",
    "note_create",
    "edit_begin",
    "edit_save_draft",
    "edit_add_image",
    "edit_finish",
    "edit_discard",
    "office_status",
    "office_take",
    "revisions_list",
    "trash_restore",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("tauri-build lỗi");
}
