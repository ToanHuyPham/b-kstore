import { call, type ErrorShape } from './api';

/** Màn hình mở ra lúc khởi động. */
export type AppState =
  | { screen: 'start'; suggested_path: string | null }
  | { screen: 'home'; library_path: string }
  | { screen: 'library_error'; library_path: string; error: ErrorShape; suggested_path: string | null };

/** Nền cửa sổ: Mica, hay nền đặc khi Windows tắt Transparency effects. */
export type Backdrop = 'mica' | 'solid';

/** Kết quả kiểm thư mục định đặt Thư viện mới. `error` là lý do không tạo được ở đó. */
export type PathCheck = { onedrive: boolean; error: ErrorShape | null };

/** Gọi lại khi đang ở màn hình lỗi là thử mở lại Thư viện. */
export const appState = () => call<AppState>('app_state');
export const libraryCheckPath = (path: string) => call<PathCheck>('library_check_path', { path });
export const libraryCreate = (path: string) => call<AppState>('library_create', { path });
export const libraryOpen = (path: string) => call<AppState>('library_open', { path });
/** Hộp thoại chọn thư mục của Windows, mở sẵn ở `start`. Trả về `null` khi bấm Hủy. */
export const folderPick = (start: string | null) => call<string | null>('folder_pick', { start });
export const windowBackdrop = () => call<Backdrop>('window_backdrop');

/** Hỏi thư mục rồi mở Thư viện trong đó. Trả về `null` khi bấm Hủy. */
export async function pickAndOpenLibrary(start: string | null): Promise<AppState | null> {
  const path = await folderPick(start);
  return path ? libraryOpen(path) : null;
}

// Sách, Mục, Nhãn (US-04 tới US-08)

export type Tag = { id: number; name: string };
export type TagSummary = Tag & { book_count: number };
export type ReadStatus = 'unread' | 'reading' | 'done';

/** Một Sách trong danh sách. Có `cover_hash` là có ảnh bìa; không có thì vẽ bìa màu `cover_color`. */
export type BookSummary = {
  id: number;
  title: string;
  description: string;
  cover_hash: string | null;
  cover_color: string;
  tags: Tag[];
  document_count: number;
  done_count: number;
  created_at: string;
  last_read_at: string | null;
};
/** Loại file của Tài liệu, như cột `revisions.kind`. */
export type DocKind = 'pdf' | 'word' | 'sheet' | 'slide' | 'md' | 'html' | 'txt' | 'epub' | 'image' | 'diagram' | 'audio' | 'video';
/** `page_count` là số Trang của PDF, số sheet của bảng tính. */
export type DocumentItem = {
  id: number;
  title: string;
  status: ReadStatus;
  kind: DocKind | null;
  page_count: number | null;
  /** Có chữ để tìm bên trong. PDF scan thì không. */
  has_text: boolean;
};
export type Section = { id: number; title: string; documents: DocumentItem[] };
/** Thông tin Sách và Mục lục. */
export type BookDetail = BookSummary & {
  sections: Section[];
  /** Tài liệu đọc gần nhất trong Sách. */
  last_document_id: number | null;
};
export type ContinueReading = {
  document_id: number;
  document_title: string;
  book_id: number;
  book_title: string;
  kind: DocKind | null;
  /** Trang đang đọc của PDF, slide, hay thứ tự sheet của bảng tính. */
  page_no: number | null;
  page_count: number | null;
  /** Mili giây đang dở của âm thanh, video. */
  time_ms: number | null;
};
/** Bài đang viết dở từ lần app tắt giữa chừng. */
export type Draft = { session_id: string; document_id: number; book_id: number; title: string };
export type HomeInfo = { continue_reading: ContinueReading | null; drafts: Draft[] };
export type BooksSort = 'recent' | 'title';
/** Cỡ hiện PDF: Vừa khung, hoặc 50 tới 300 phần trăm (US-15). */
export type PdfZoom = 'fit-page' | number;
/** `system` là theo Windows. */
export type Theme = 'light' | 'dark' | 'system';
/** 5 mức cỡ chữ khi đọc (US-22). */
export const FONT_SIZES = [14, 16, 18, 20, 24] as const;
export type Settings = {
  books_sort: BooksSort;
  theme: Theme;
  font_size: number;
  pdf_zoom: PdfZoom;
  play_rate: number;
  /** Người dùng đã ẩn cột trái (US-14). */
  side_hidden: boolean;
};
/** Các tốc độ phát âm thanh, video (US-45). */
export const PLAY_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
/** Tên, mô tả, Nhãn như trong hộp Tạo Sách hay Sửa Sách. */
export type BookInput = { title: string; description: string; tags: string[] };

export const homeGet = () => call<HomeInfo>('home_get');
export const booksList = (tagId: number | null) => call<BookSummary[]>('books_list', { tag_id: tagId });
export const bookGet = (bookId: number) => call<BookDetail>('book_get', { book_id: bookId });
/** Gửi lại cùng `requestId` thì nhận lại Sách vừa tạo, không tạo thêm. */
export const bookCreate = (requestId: string, input: BookInput) =>
  call<BookDetail>('book_create', { request_id: requestId, ...input });
export const bookUpdate = (bookId: number, input: BookInput) =>
  call<BookDetail>('book_update', { book_id: bookId, ...input });
/** `path` là `null` thì bỏ ảnh bìa, về bìa tự vẽ. */
export const bookSetCover = (bookId: number, path: string | null) =>
  call<BookDetail>('book_set_cover', { book_id: bookId, path });
/** Hộp thoại chọn ảnh bìa của Windows. Trả về `null` khi bấm Hủy. */
export const coverPick = () => call<string | null>('cover_pick');
export const tagsList = () => call<TagSummary[]>('tags_list');
export const tagRename = (tagId: number, name: string) => call<Tag>('tag_rename', { tag_id: tagId, name });
export const tagDelete = (tagId: number) => call<null>('tag_delete', { tag_id: tagId });
export const sectionCreate = (bookId: number, title: string) =>
  call<BookDetail>('section_create', { book_id: bookId, title });
export const sectionRename = (sectionId: number, title: string) =>
  call<BookDetail>('section_rename', { section_id: sectionId, title });
export const sectionsReorder = (bookId: number, sectionIds: number[]) =>
  call<BookDetail>('sections_reorder', { book_id: bookId, section_ids: sectionIds });
/** Mục vào Thùng rác. Mục cuối cùng của Sách thì Rust báo `LAST_SECTION`. Trả về dòng Thùng rác, để Khôi phục ngay. */
export const sectionDelete = (sectionId: number) => call<number>('section_delete', { section_id: sectionId });
/** File gốc và tên file không đổi. */
export const documentRename = (documentId: number, title: string) =>
  call<BookDetail>('document_rename', { document_id: documentId, title });
/** Đưa các Tài liệu, theo thứ tự này, vào một Mục của Sách bất kỳ: trước `beforeId`, `null` là cuối Mục. */
export const documentsMove = (documentIds: number[], sectionId: number, beforeId: number | null) =>
  call<null>('documents_move', { document_ids: documentIds, section_id: sectionId, before_id: beforeId });
/** Sách và mọi thứ bên trong vào Thùng rác. Trả về dòng Thùng rác, để Khôi phục ngay. */
export const bookDelete = (bookId: number) => call<number>('book_delete', { book_id: bookId });
/** Các Tài liệu vào Thùng rác trong một lượt. Trả về dòng Thùng rác, để Khôi phục ngay. */
export const documentsDelete = (documentIds: number[]) => call<number>('documents_delete', { document_ids: documentIds });
export const settingsGet = () => call<Settings>('settings_get');
/** `backup_folder` hiện ở `backupStatus`, không nằm trong `Settings`. */
export const settingsUpdate = (changes: Partial<Settings> & { backup_folder?: string }) => call<Settings>('settings_update', { changes });

// Thêm file (US-09 tới US-13). Giao diện gửi từng file một: import_begin, đọc PDF, Word ở giao diện, rồi import_commit.

/** Một file sau `import_begin`. `duplicate`: đã có File gốc giống hệt, ở `found_in`, hoặc chỉ còn trong Thùng rác. */
export type ImportItem = {
  item_id: string | null;
  file_name: string;
  kind: DocKind | null;
  state: 'ready' | 'duplicate' | 'rejected';
  found_in: { book: string; section: string } | null;
  /** File chỉ còn trong Thùng rác. `document_id` trống khi file là Bản cũ của Tài liệu `old_version_of` đang dùng. */
  in_trash: { trash_id: number; document_id: number | null; old_version_of: string | null } | null;
  error: ErrorShape | null;
};
/** Số Trang và chữ từng Trang của PDF, do pdf.js đọc. */
export type PdfText = { page_count: number; texts: { page_no: number; body: string }[] };
/** Thứ giao diện đọc ra từ file đang thêm: chữ của PDF, hoặc HTML của .docx do mammoth.js đổi. */
export type Converted = PdfText | { html: string };
/** pdf.js hay mammoth.js không mở được file: có password, hoặc hỏng. */
export type ConvertFailure = 'password' | 'corrupt' | 'unsupported';
export type ImportedDocument = {
  id: number;
  title: string;
  section_id: number;
  position: number;
  kind: DocKind;
  page_count: number | null;
  status: ReadStatus;
};

/** Mỗi lần thêm tối đa bấy nhiêu file, như `max_files_per_import` của Rust. */
export const MAX_FILES_PER_IMPORT = 100;

/** Nơi nhận file: thêm vào cuối một Mục, hoặc Thay file của một Tài liệu. */
export type ImportTarget = { section_id: number } | { document_id: number };

export const importBegin = (target: ImportTarget, paths: string[]) =>
  call<{ items: ImportItem[] }>('import_begin', { target, paths });
/**
 * Nhờ Office trên máy tạo bản PDF của file đã nhận, tối đa 60 giây. `ready` là đã có PDF ở `importLayoutUrl`;
 * `note` là vì sao không có, file vẫn thêm được. .doc, .pptx, .ppt mà không tạo được thì ném lỗi và file bị bỏ.
 */
export const importLayout = (itemId: string) =>
  call<{ ready: boolean; note: string | null }>('import_layout', { item_id: itemId });
export const importCommit = (
  itemId: string,
  allowDuplicate: boolean,
  converted: Converted | null,
  failure: ConvertFailure | null,
) =>
  call<{ document: ImportedDocument; lost_bookmarks: number; missing_images: string[] }>('import_commit', {
    item_id: itemId,
    allow_duplicate: allowDuplicate,
    converted,
    failure,
  });
/** Bỏ các file đã nhận mà chưa ghi. */
export const importCancel = (itemIds: string[]) => call<null>('import_cancel', { item_ids: itemIds });
/** Thư mục đọc được thành Sách: mỗi thư mục có file là một Mục. `title` là `null` với các file nằm ngay trong thư mục đã chọn. */
export type FolderSection = { title: string | null; paths: string[] };
/** `skipped` là các loại file app không đọc được, `ext` trống là file không có đuôi. */
export type FolderPlan = { title: string; sections: FolderSection[]; skipped: { ext: string; count: number }[]; unreadable: number };
/** Xem một thư mục có những file nào thêm được. Trả về `null` khi `path` không phải thư mục. */
export const folderScan = (path: string) => call<FolderPlan | null>('folder_scan', { path });
/** Hộp thoại chọn file của Windows, chỉ hiện các loại app đọc được. `multiple` là chọn được nhiều file. Bấm Hủy thì trả về danh sách trống. */
export const importPick = (multiple: boolean) => call<string[]>('import_pick', { multiple });

// Đọc (US-14 tới US-23)

/** Chỗ đang đọc: PDF, slide, bảng tính dùng `page_no` và `ratio`; âm thanh, video dùng `time_ms`; loại khác dùng `char_offset`. */
export type Position = {
  page_no?: number | null;
  ratio?: number | null;
  time_ms?: number | null;
  char_offset?: number | null;
};
export type Neighbor = { id: number; title: string };
/** `flow` là Dễ đọc, `layout` là Đúng bố cục: bản PDF do Office tạo. */
export type ViewMode = 'flow' | 'layout';
/** Một sheet của bảng tính. `widths` là số ký tự dài nhất của từng cột; `truncated` là file còn dòng nữa không hiện. */
export type SheetInfo = { name: string; rows: number; widths: number[]; truncated: boolean };
/** Ô có chữ: cột (đếm từ 0), chữ, và có phải số không. */
export type SheetCell = [column: number, text: string, number: boolean];
export type OpenedDocument = {
  id: number;
  title: string;
  book_id: number;
  book_title: string;
  section_title: string;
  revision_id: number;
  kind: DocKind;
  file_name: string;
  page_count: number | null;
  size_bytes: number;
  added_at: string;
  status: ReadStatus;
  position: Position;
  /** File có script, đã bị tắt (US-17). */
  had_script: boolean;
  /** Theo thứ tự Mục lục, qua cả ranh giới Mục. */
  previous: Neighbor | null;
  next: Neighbor | null;
  /** File gốc mất hoặc hỏng: không đọc được. */
  damaged: boolean;
  /** Các sheet của bảng tính. Loại khác thì trống. */
  sheets: SheetInfo[];
  /** Các chế độ xem của Word, Excel, PowerPoint. Loại khác thì trống. */
  modes: ViewMode[];
  view_mode: ViewMode | null;
  /** App Office sửa được Tài liệu này. `null` với loại khác. */
  office_app: OfficeApp | null;
  /** Mã lần sửa bằng `office_app` đang mở. */
  office_session: string | null;
  /** Có khi đang đọc thử một Bản cũ. */
  old_version: OldVersion | null;
  /** Từ đầu tới cuối, bản không còn đúng vị trí nằm cuối. Đọc thử Bản cũ thì trống. */
  bookmarks: Bookmark[];
  /** Như `bookmarks`. */
  highlights: Highlight[];
  /** Số Trang của PDF chỉ có ảnh, chưa đọc chữ bên trong. */
  image_pages: number;
};

/**
 * Mở Tài liệu: Trạng thái đọc thành Đang đọc, trừ khi đã là Đã đọc.
 * `revisionId` là đọc thử Bản cũ đó: không đổi Trạng thái đọc hay Chỗ đang đọc.
 */
export const documentOpen = (documentId: number, revisionId: number | null) =>
  call<OpenedDocument>('document_open', { document_id: documentId, revision_id: revisionId });
/** `count` dòng của sheet thứ `sheet` (đếm từ 1), từ dòng `from` (đếm từ 0). Ô trống không có trong danh sách. */
export const sheetRows = (revisionId: number, sheet: number, from: number, count: number) =>
  call<SheetCell[][]>('sheet_rows', { revision_id: revisionId, sheet, from, count });
/** Đổi giữa Dễ đọc và Đúng bố cục, nhớ cho từng Tài liệu. */
export const readingSetView = (documentId: number, mode: ViewMode) =>
  call<null>('reading_set_view', { document_id: documentId, mode });
/** Ghi Chỗ đang đọc. `finished` là đã ở cuối đủ lâu. Trả về Trạng thái đọc sau khi ghi. */
export const readingSave = (documentId: number, revisionId: number, position: Position | null, finished: boolean) =>
  call<ReadStatus>('reading_save', { document_id: documentId, revision_id: revisionId, position, finished });
// Bookmark (US-21). Mỗi lần đổi đều trả về cả danh sách theo thứ tự mới.

export type Bookmark = {
  id: number;
  position: Position;
  /** Đoạn chữ ở chỗ đánh dấu. Trống với Trang, giây, hay chỗ không có chữ. */
  quote: string;
  note: string;
  /** Không còn đúng vị trí: bấm vào thì mở đầu Tài liệu. */
  is_lost: boolean;
};
/** Đánh dấu một chỗ của bản đang mở. Chỗ đó có Bookmark rồi thì trả về Bookmark đó. */
export const bookmarkAdd = (documentId: number, revisionId: number, position: Position) =>
  call<{ id: number; bookmarks: Bookmark[] }>('bookmark_add', { document_id: documentId, revision_id: revisionId, position });
export const bookmarkUpdate = (id: number, note: string) => call<Bookmark[]>('bookmark_update', { bookmark_id: id, note });
export const bookmarkDelete = (id: number) => call<Bookmark[]>('bookmark_delete', { bookmark_id: id });
/** Hoàn tác lần xóa gần nhất. */
export const bookmarkRestore = (id: number) => call<Bookmark[]>('bookmark_restore', { bookmark_id: id });

// Đoạn tô (US-48). Mỗi lần đổi đều trả về cả danh sách của Tài liệu theo thứ tự mới.

export type HighlightColor = 'yellow' | 'green' | 'blue' | 'pink';
export type Highlight = {
  id: number;
  /** Trang và độ cao, hoặc ký tự đầu của đoạn. Chỗ này gần đúng, vẽ thì tìm lại `quote` quanh đó. */
  position: Position;
  quote: string;
  color: HighlightColor;
  note: string;
  /** Bản đang dùng không còn đoạn chữ này. */
  is_lost: boolean;
};
/** Tô một đoạn của bản đang mở. Tô lại đúng đoạn đó thì chỉ đổi màu. */
export const highlightAdd = (documentId: number, revisionId: number, position: Position, quote: string, color: HighlightColor) =>
  call<{ id: number; highlights: Highlight[] }>('highlight_add', { document_id: documentId, revision_id: revisionId, position, quote, color });
/** `null` là giữ nguyên. */
export const highlightUpdate = (id: number, color: HighlightColor | null, note: string | null) =>
  call<Highlight[]>('highlight_update', { highlight_id: id, color, note });
export const highlightDelete = (id: number) => call<Highlight[]>('highlight_delete', { highlight_id: id });
/** Hoàn tác lần bỏ tô gần nhất. */
export const highlightRestore = (id: number) => call<Highlight[]>('highlight_restore', { highlight_id: id });

/** Các Đoạn tô của một Tài liệu trong Sách. */
export type DocumentHighlights = { document_id: number; title: string; section_title: string; kind: DocKind | null; highlights: Highlight[] };
/** Mọi Đoạn tô trong Sách theo thứ tự Mục lục, chỉ có Tài liệu nào có Đoạn tô. */
export const bookHighlights = (bookId: number) => call<DocumentHighlights[]>('book_highlights', { book_id: bookId });

// Nét bút (US-49, US-53)

/** `marker` là bút dạ. */
export type Pen = 'black' | 'red' | 'blue' | 'green' | 'marker';
/**
 * Chỗ bám của nét trên chữ: đoạn `quote` nằm gần ký tự `char_offset`. Bám vào ảnh thì `quote` là địa chỉ ảnh, `image_width`
 * là bề ngang ảnh lúc vẽ.
 */
export type Anchor = { char_offset: number; quote: string; image_width: number | null };
/**
 * Có đúng một trong hai: `page_no` hoặc `anchor`. `points` là `[x, y, x, y, …]`. Trên Trang thì đơn vị là một phần mười
 * nghìn bề ngang Trang, trên chữ thì tính từ chỗ bám, xem `read/textInk.ts`.
 */
export type Stroke = {
  id: number;
  page_no: number | null;
  anchor: Anchor | null;
  color: Pen;
  points: number[];
  /** Mã băm của ảnh khi đây là Ảnh dán (US-54), `points` là trái, trên, phải, dưới. */
  picture?: string;
};
/** Nét trên chữ trong bản nháp của màn hình Viết. */
export type DraftStroke = Pick<Stroke, 'color' | 'points' | 'picture'> & { anchor: Anchor };
export const strokesList = (documentId: number) => call<Stroke[]>('strokes_list', { document_id: documentId });
/** Trả về mã của nét. */
export const strokeAdd = (documentId: number, revisionId: number, { page_no, anchor, color, points, picture }: Omit<Stroke, 'id'>) =>
  call<number>('stroke_add', { document_id: documentId, revision_id: revisionId, page_no, anchor, color, points, picture });
export const strokeDelete = (id: number) => call<null>('stroke_delete', { stroke_id: id });
/** Cất một ảnh để dán lên Tài liệu. Trả về mã băm. */
export const pictureAdd = async (file: File) => (await call<{ hash: string }>('picture_add', new Uint8Array(await file.arrayBuffer()))).hash;
/** Như `pictureAdd`, với ảnh kéo từ File Explorer: Rust tự đọc file. */
export const pictureAddFile = async (path: string) => (await call<{ hash: string }>('picture_add', { path })).hash;

// Đọc chữ trong ảnh của PDF scan (US-50)

/** Các Trang chỉ có ảnh mà chưa đọc chữ. */
export const ocrPending = (documentId: number, revisionId: number) =>
  call<number[]>('ocr_pending', { document_id: documentId, revision_id: revisionId });
/** Đọc chữ của một Trang rồi ghi vào Thư viện. `gray` là ảnh xám, mỗi điểm một byte. */
export const ocrPage = (documentId: number, revisionId: number, pageNo: number, width: number, height: number, gray: Uint8Array) =>
  call<null>('ocr_page', gray, {
    'x-document-id': String(documentId),
    'x-revision-id': String(revisionId),
    'x-page-no': String(pageNo),
    'x-width': String(width),
    'x-height': String(height),
  });

// Tìm kiếm (US-24)

/** Một dòng kết quả. Mỗi Tài liệu một dòng, ở chỗ khớp nhất. */
export type Found = {
  type: 'book' | 'section' | 'document';
  book_id: number;
  section_id: number | null;
  document_id: number | null;
  kind: DocKind | null;
  title: string;
  /** "Sách › Mục" với Tài liệu, tên Sách với Mục. */
  place: string;
  /** Trang, slide hoặc sheet. */
  page_no: number | null;
  sheet: string | null;
  /** Dòng trong sheet, đếm từ 0. */
  row: number | null;
  char_offset: number | null;
  /** Các khúc của đoạn trích: chữ, và có phải từ khóa không. Trống khi chỉ khớp tên. */
  snippet: [text: string, hit: boolean][];
};
export const search = (q: string, cursor: number | null) =>
  call<{ results: Found[]; next_cursor: number | null }>('search', { q, limit: 50, cursor });

export const readingSetStatus = (documentId: number, status: ReadStatus) =>
  call<ReadStatus>('reading_set_status', { document_id: documentId, status });
// Viết và sửa trong app (US-37, US-38, US-39)

/** Một lần viết hay sửa đang mở. `kind` là `diagram` thì `body` là file .svg của Sơ đồ. */
export type EditSession = {
  session_id: string;
  document_id: number;
  book_id: number;
  book_title: string;
  section_title: string;
  kind: 'md' | 'txt' | 'diagram';
  /** Bài viết chưa bấm Xong lần nào. */
  is_new: boolean;
  title: string;
  /** Chữ của bài, luôn xuống dòng bằng `\n`. */
  body: string;
  /** Đang mở lại bản nháp: `body` hay `title` đã khác bản trước. */
  changed: boolean;
  /** Các nét bút trên chữ. */
  strokes: Stroke[];
  /** Đang mở lại bản nháp: các nét đã khác của Tài liệu. */
  drawn: boolean;
  saved_at: string | null;
  /** Chỗ đang đọc, đếm theo code point trong `body`. */
  char_offset: number | null;
  draft_save_seconds: number;
};
/** Kết quả bấm Xong. `document` là `null` khi Bài viết mới không có gì; `old_revision` là `null` khi không đổi chữ nào. */
export type Finished = {
  document: { id: number; title: string; kind: DocKind; status: ReadStatus } | null;
  old_revision: { id: number; expires_at: string } | null;
  lost_bookmarks: number;
};
/** Chỗ đặt Bài viết mới: cuối một Mục, hoặc ngay sau một Tài liệu. */
export type NoteTarget = { section_id: number } | { after_document_id: number };

export const noteCreate = (target: NoteTarget) => call<EditSession>('note_create', { target });
export const diagramCreate = (target: NoteTarget) => call<EditSession>('note_create', { target, diagram: true });
/** Bắt đầu sửa trong app, hoặc mở lại lần sửa còn dở. */
export const editBegin = (documentId: number) => call<EditSession>('edit_begin', { document_id: documentId });
/** `body` là `null` khi chữ giống hệt bản trước, `strokes` là `null` khi các nét giống hệt của Tài liệu. */
export const editSaveDraft = (sessionId: string, title: string, body: string | null, strokes: DraftStroke[] | null) =>
  call<{ saved_at: string }>('edit_save_draft', { session_id: sessionId, title, body, strokes: strokes ?? undefined });
/** Chèn ảnh dán hay chọn bằng nút. Trả về địa chỉ để viết trong bài. */
export const editAddImage = async (sessionId: string, file: File) =>
  (await call<{ src: string }>('edit_add_image', new Uint8Array(await file.arrayBuffer()), { 'x-session-id': sessionId })).src;
/** Chèn ảnh kéo từ File Explorer, Rust tự đọc file. */
export const editAddImageFile = async (sessionId: string, path: string) =>
  (await call<{ src: string }>('edit_add_image', { session_id: sessionId, path })).src;
/** `charOffset` là chỗ đang xem trong `body`, để màn hình Đọc mở đúng chỗ đó. */
export const editFinish = (sessionId: string, title: string, body: string | null, charOffset: number | null, strokes: DraftStroke[] | null) =>
  call<Finished>('edit_finish', { session_id: sessionId, title, body, char_offset: charOffset, strokes: strokes ?? undefined });
export const editDiscard = (sessionId: string) => call<null>('edit_discard', { session_id: sessionId });

// Sửa bằng Word, Excel, PowerPoint (US-40)

export type OfficeApp = 'word' | 'excel' | 'powerpoint';
/** Máy có app nào. */
export const officeStatus = () => call<Record<OfficeApp, boolean>>('office_status');
/** Mở bản làm việc của Tài liệu bằng app Office của nó, hoặc mở lại khi đang sửa dở. */
export const officeEditBegin = (documentId: number) =>
  call<{ app: OfficeApp; session_id: string }>('edit_begin', { document_id: documentId });
/** Nhận bản vừa lưu trong Office, rồi đi tiếp như Thêm file. `null` là file đang bị giữ, chưa lấy được. */
export const officeTake = (documentId: number) => call<ImportItem | null>('office_take', { document_id: documentId });

/** Mở link bằng app của Windows. Chỉ http, https, mailto; loại khác báo `LINK_BLOCKED`. */
export const linkOpen = (url: string) => call<null>('link_open', { url });

// Bản cũ (US-41)

/** Một Bản cũ của Tài liệu. `reason` là vì sao nó bị thay. */
export type OldVersion = {
  revision_id: number;
  trash_id: number;
  kind: DocKind;
  file_name: string;
  size_bytes: number;
  reason: 'edited' | 'office' | 'replaced' | 'restored';
  replaced_at: string;
  expires_at: string;
};

/** Các Bản cũ, bản vừa bị thay đứng đầu. */
export const revisionsList = (documentId: number) => call<OldVersion[]>('revisions_list', { document_id: documentId });

// Thùng rác (US-28 tới US-30)

/** Một dòng của Thùng rác. Bản cũ của cùng một Tài liệu gom thành một dòng, các bản nằm trong `versions`. */
export type TrashLine = {
  trash_ids: number[];
  kind: 'book' | 'section' | 'document' | 'revision';
  label: string;
  /** Chỗ cũ: "Sách › Mục" với Tài liệu, tên Sách với Mục, trống với Sách. */
  place: string;
  document_count: number;
  /** Sách hay Mục đã trở lại theo một Tài liệu, dòng này là phần còn lại. */
  partial: boolean;
  versions: OldVersion[];
  deleted_at: string;
  expires_at: string;
};
/** Chỗ của thứ vừa khôi phục. `section_id` trống là cả Sách, `document_id` trống là cả Mục hay cả Sách. */
export type Restored = { book_id: number; section_id: number | null; document_id: number | null; place: string; lost_bookmarks: number };
export type Purged = { document_count: number; old_version_count: number; size_bytes: number };

export const trashList = () => call<TrashLine[]>('trash_list');
/** Có `documentId` thì chỉ lấy Tài liệu đó ra khỏi dòng. Dòng Bản cũ thì bản đó lên thay, bản đang dùng thành Bản cũ. */
export const trashRestore = (trashId: number, documentId: number | null = null) =>
  call<Restored>('trash_restore', { trash_id: trashId, document_id: documentId });
/** Xóa hẳn các dòng này thì mất gì. Không đổi gì. */
export const trashPurgePreview = (trashIds: number[]) => call<Purged>('trash_purge_preview', { trash_ids: trashIds });
export const trashPurge = (trashIds: number[]) => call<Purged>('trash_purge', { trash_ids: trashIds });

/** Hộp lưu file của Windows, điền sẵn tên file lúc thêm vào. Trả về `null` khi bấm Hủy. */
export const documentSavePick = (documentId: number) =>
  call<string | null>('document_save_pick', { document_id: documentId });
/** Chép File gốc của bản đang dùng ra `path` (US-31). */
export const documentSaveOriginal = (documentId: number, path: string) =>
  call<null>('document_save_original', { document_id: documentId, path });

/** Kết quả Xuất sách. `damaged` là tên các Tài liệu có File gốc bị hỏng nên không có trong folder. */
export type Exported = { folder: string; document_count: number; damaged: string[] };
/** Xuất sách thành một folder mới trong `folder` (US-32). Tiến độ ở event `job:progress`. */
export const bookExport = (bookId: number, folder: string) =>
  call<Exported>('book_export', { book_id: bookId, folder });

// Backup và Khôi phục từ backup (US-33, US-34, US-35)

/** Một lần backup. `files_missing` là số file trong Thư viện mất hay hỏng từ trước, nên backup cũng không có. */
export type BackupLine = {
  folder: string;
  status: 'running' | 'ok' | 'failed';
  started_at: string;
  finished_at: string | null;
  files_missing: number;
  error_code: string | null;
};
/** `warn_days` chỉ có khi đã quá 7 ngày chưa backup được. */
export type BackupStatus = {
  folder: string | null;
  same_drive: boolean;
  last: BackupLine | null;
  last_ok: BackupLine | null;
  warn_days: number | null;
};
/** Một bản backup. `library_path` là chỗ của Thư viện lúc backup. */
export type Snapshot = {
  path: string;
  created_at: string;
  library_path: string;
  book_count: number;
  document_count: number;
  size_bytes: number;
};
/** Thư viện vừa khôi phục, và những gì không lấy lại được. */
export type RestoredLibrary = {
  state: AppState;
  damaged: string[];
  covers: string[];
  /** Thư mục backup cũ không có trên máy này. */
  missing_backup_folder: string | null;
};

export const backupStatus = () => call<BackupStatus>('backup_status');
/** Bắt đầu backup rồi trả về ngay. Xong thì có event `backup:done`. */
export const backupRun = () => call<null>('backup_run');
export const backupSnapshots = (folder: string) => call<Snapshot[]>('backup_snapshots', { folder });
/** Dựng Thư viện ở thư mục trống `path` rồi mở nó. Thư viện đang dùng vẫn nằm nguyên chỗ cũ. */
export const backupRestore = (snapshot: string, path: string) =>
  call<RestoredLibrary>('backup_restore', { snapshot, path });
