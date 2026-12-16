async function hasPersonalStorage() {
  if (typeof indexedDB.databases === "function") {
    try {
      return (await indexedDB.databases()).some(
        (db) => db.name === "my-goods-device",
      );
    } catch {
      return true;
    }
  }
  return new Promise((resolve) => {
    const request = indexedDB.open("my-goods-device");
    let missing = false;
    request.onupgradeneeded = (event) => {
      missing = event.oldVersion === 0;
      request.transaction.abort();
    };
    request.onerror = () => resolve(!missing);
    request.onsuccess = () => {
      request.result.close();
      resolve(true);
    };
  });
}

export async function prepareDemo() {
  const response = await fetch("/demo/pack.json");
  if (response.status === 404) return;
  if (!response.ok) throw new Error("샘플 묶음을 열 수 없어요.");
  const data = await response.json();
  if (
    data.profile?.id !== "sample-device" ||
    data.goods?.length !== 28 ||
    data.entries?.length !== 7 ||
    data.boards?.length !== 3 ||
    Object.keys(data.photos ?? {}).length !== 20
  )
    throw new Error("샘플 묶음이 올바르지 않아요.");
  if (
    localStorage.getItem("goods-sample") === null &&
    !(await hasPersonalStorage())
  )
    localStorage.setItem("goods-sample", "on");
  return data;
}

export function seedDemo(tx, data) {
  for (const key of ["goods", "entries"]) {
    const store = tx.objectStore(key);
    for (const item of data[key]) store.add(item);
  }
  const settings = tx.objectStore("settings");
  for (const key of [
    "profile",
    "categories",
    "boards",
    "shelfRows",
    "decor",
    "props",
  ])
    settings.add(data[key], key);
}
