// Chế độ JSON thô (FR-WEB-29, BR-106): chọn tệp dữ liệu, sửa văn bản, kiểm cú pháp + schema trực tiếp bằng cùng bộ kiểm
// SRS-04 (firstSchemaError); Áp dụng = một OpGroup thay cả tệp → hoàn tác/lưu/áp nóng như editor (đồng bộ hai chiều:
// văn bản nạp lại khi dữ liệu đổi từ editor khác mà chưa sửa). T-0094.
import { useEffect, useMemo, useState } from 'react';

import { firstSchemaError, ptr, setOp } from '@gamestudio/web-shared';

import { useEditorCtx } from './use-editor.js';

export function RawJsonPanel() {
  const { s, core, canEdit } = useEditorCtx();
  const files = useMemo(() => Object.keys(s.doc).sort(), [s.doc]);
  const [file, setFile] = useState(files[0] ?? 'game.json');
  const pretty = JSON.stringify(s.doc[file] ?? null, null, 2);
  const [txt, setTxt] = useState(pretty);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setTxt(pretty);
  }, [pretty, dirty]);
  let err: string | null = null;
  let value: unknown;
  try {
    value = JSON.parse(txt);
    err = dirty ? firstSchemaError(s.doc, [setOp(ptr(file), value)]) : null;
  } catch (e) {
    err = `JSON lỗi: ${(e as Error).message}`;
  }
  const applyIt = () => {
    if (err) return;
    core.apply([setOp(ptr(file), value)], `JSON thô: ${file}`);
    setDirty(false);
  };
  return (
    <div className="stack">
      <div className="row">
        <select value={file} onChange={(e) => (setFile(e.target.value), setDirty(false))}>
          {files.map((f) => (
            <option key={f}>{f}</option>
          ))}
        </select>
        <button disabled={!canEdit || s.readonly || !dirty || !!err} onClick={applyIt}>
          Áp dụng
        </button>
        <button className="ghost" disabled={!dirty} onClick={() => (setTxt(pretty), setDirty(false))}>
          Huỷ sửa
        </button>
      </div>
      <textarea
        className="mono"
        rows={24}
        spellCheck={false}
        readOnly={!canEdit || s.readonly}
        value={txt}
        onChange={(e) => (setTxt(e.target.value), setDirty(true))}
        aria-invalid={!!err}
      />
      {err ? (
        <p className="alert">{err}</p>
      ) : (
        <p className="muted">{dirty ? 'Hợp lệ theo schema.' : 'Đang khớp dữ liệu hiện tại.'}</p>
      )}
    </div>
  );
}
