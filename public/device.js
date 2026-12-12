const initialProfile = {
  id: "device",
  name: "기기 보관함",
  roomName: "나의 작은 수집방",
  public: false,
  theme: "ribbon",
};
const database = new Promise((resolve, reject) => {
  const open = indexedDB.open("my-goods-device", 2);
  open.onupgradeneeded = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains("goods"))
      db.createObjectStore("goods", { keyPath: "id" });
    if (!db.objectStoreNames.contains("settings"))
      db.createObjectStore("settings");
    db.createObjectStore("entries", { keyPath: "id" });
  };
  open.onsuccess = () => {
    open.result.onversionchange = () => open.result.close();
    resolve(open.result);
  };
  open.onerror = () => reject(open.error);
});

async function transaction(name, mode, fn) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const store = tx.objectStore(Array.isArray(name) ? name[0] : name);
    let value;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () =>
      reject(new Error("기기에 저장하지 못했어요. 저장 공간을 확인해 주세요."));
    fn(
      store,
      (result) => {
        value = result;
      },
      tx,
    );
  });
}

export async function deviceApi(path, method, data) {
  if (path === "me") {
    const user = await transaction("settings", "readonly", (store, finish) => {
      const read = store.get("profile");
      read.onsuccess = () => finish(read.result || initialProfile);
    });
    return { user };
  }
  if (path === "profile") {
    const profile = {
      ...initialProfile,
      name: data.name.trim(),
      roomName: data.roomName.trim(),
      theme: data.theme,
    };
    if (!profile.name || !profile.roomName)
      throw new Error("닉네임과 전시룸 이름을 입력해 주세요.");
    return transaction("settings", "readwrite", (store, finish) => {
      store.put(profile, "profile");
      finish(profile);
    });
  }
  if (path === "requests" || path === "rooms") return [];
  if (path === "ledger" && method === "GET") {
    return transaction(
      ["goods", "entries"],
      "readonly",
      (goods, finish, tx) => {
        const items = goods.getAll();
        const entries = tx.objectStore("entries").getAll();
        entries.onsuccess = () => {
          const newest = (a, b) =>
            b.date.localeCompare(a.date) || b.created - a.created;
          finish({
            items: items.result.sort(newest),
            entries: entries.result.sort(newest),
          });
        };
      },
    );
  }
  if (path === "entries" || path.startsWith("entries/")) {
    const id = path === "entries" ? data.id : path.slice(8);
    return transaction(
      ["entries", "goods"],
      "readwrite",
      (store, finish, tx) => {
        if (method === "POST") {
          const checked = tx.objectStore("goods").getKey(id);
          checked.onsuccess = () => {
            if (checked.result) {
              tx.abort();
              return;
            }
            store.add({ ...data, created: Date.now() });
          };
        } else {
          const read = store.get(id);
          read.onsuccess = () => {
            if (!read.result) {
              tx.abort();
              return;
            }
            if (method === "DELETE") store.delete(id);
            else store.put({ ...read.result, ...data, id });
          };
        }
        finish({ id });
      },
    );
  }
  if (path === "goods" && method === "GET") {
    return transaction("goods", "readonly", (store, finish) => {
      const read = store.getAll();
      read.onsuccess = () =>
        finish(
          read.result.sort(
            (a, b) => b.date.localeCompare(a.date) || b.created - a.created,
          ),
        );
    });
  }
  if (path === "layout") {
    return transaction("goods", "readwrite", (store, finish) => {
      for (const { id, placement } of data.placements) {
        const read = store.get(id);
        read.onsuccess = () => {
          if (read.result) store.put({ ...read.result, placement });
        };
      }
      finish({});
    });
  }
  if (path === "goods" && method === "POST") {
    const { purchaseId, ...details } = data;
    const id = purchaseId || crypto.randomUUID();
    if (!details.name.trim() || !details.photo)
      throw new Error("이름과 사진을 입력해 주세요.");
    return transaction(
      ["goods", "entries"],
      "readwrite",
      (goods, finish, tx) => {
        if (purchaseId) {
          const entries = tx.objectStore("entries");
          const read = entries.get(id);
          read.onsuccess = () => {
            if (read.result?.kind !== "expense") {
              tx.abort();
              return;
            }
            entries.delete(id);
          };
        }
        goods.add({
          ...details,
          id,
          created: Date.now(),
          favorite: false,
          placement: null,
        });
        finish({ id });
      },
    );
  }
  if (path.startsWith("goods/")) {
    const id = path.slice(6);
    if (method === "PUT" && !data.name.trim())
      throw new Error("굿즈 이름을 입력해 주세요.");
    return transaction("goods", "readwrite", (store, finish) => {
      if (method === "DELETE") store.delete(id);
      else {
        const read = store.get(id);
        read.onsuccess = () => {
          if (!read.result) {
            store.transaction.abort();
            return;
          }
          store.put({ ...read.result, ...data, id });
        };
      }
      finish({ id });
    });
  }
  throw new Error("서버 연결이 필요한 기능입니다.");
}
