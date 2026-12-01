// T-0054 (MOD-RTM-12, DTO-RTM-06, PSC-RTM-07; FR-RTM-21): lưu tiến trình vào IndexedDB `gs-save`, store `saves`.
// Ghi không chờ (fire-and-forget); đọc bất đồng bộ rồi gọi lại C# qua con trỏ hàm (chuỗi JSON, '' khi không có/không dùng
// được IndexedDB, ví dụ chế độ riêng tư). Không gửi gì ra mạng.
mergeInto(LibraryManager.library, {
  $GsSaveDb: function (cb) {
    try {
      var req = indexedDB.open('gs-save', 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore('saves');
      };
      req.onsuccess = function () {
        cb(req.result);
      };
      req.onerror = function () {
        cb(null);
      };
    } catch (e) {
      cb(null);
    }
  },
  GsSavePut__deps: ['$GsSaveDb'],
  GsSavePut: function (keyPtr, jsonPtr) {
    var key = UTF8ToString(keyPtr);
    var json = UTF8ToString(jsonPtr);
    GsSaveDb(function (db) {
      if (!db) return;
      try {
        db.transaction('saves', 'readwrite').objectStore('saves').put(json, key);
      } catch (e) {}
    });
  },
  GsSaveLoad__deps: ['$GsSaveDb'],
  GsSaveLoad: function (keyPtr, cbPtr) {
    var key = UTF8ToString(keyPtr);
    var done = function (s) {
      var buf = stringToNewUTF8(s || '');
      {{{ makeDynCall('vi', 'cbPtr') }}}(buf);
      _free(buf);
    };
    GsSaveDb(function (db) {
      if (!db) return done('');
      try {
        var r = db.transaction('saves', 'readonly').objectStore('saves').get(key);
        r.onsuccess = function () {
          done(typeof r.result === 'string' ? r.result : '');
        };
        r.onerror = function () {
          done('');
        };
      } catch (e) {
        done('');
      }
    });
  },
});
