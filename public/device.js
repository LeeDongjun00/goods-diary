import { categoryName } from "./categories.js";
import { demoItems } from "./catalog.js";
import {
  createBoard,
  updateBoard,
  viewBoard,
  ticketRequests,
} from "./lottery.js";

const sample = localStorage.getItem("goods-sample") === "on";
const initialProfile = {
  id: sample ? "sample-device" : "device",
  name: sample ? "샘플 보관함" : "기기 보관함",
  roomName: sample ? "샘플 수집방" : "나의 작은 수집방",
  public: false,
  theme: "ribbon",
};
function seedSamples(tx) {
  const goods = tx.objectStore("goods");
  const board = createBoard(
    initialProfile,
    {
      title: "달콤한 랜덤 굿즈",
      price: 3500,
      items: demoItems.slice(2).map((g) => g.id),
    },
    demoItems,
  );
  const winner = { id: "first", name: "하늘" };
  updateBoard(board, winner, { action: "apply" });
  const ticket = board.tickets[0].id;
  updateBoard(board, initialProfile, { action: "accepted", ticket });
  updateBoard(board, winner, { action: "draw", ticket, slot: 2 }, () => 0);
  updateBoard(board, participant, { action: "apply" });
  tx.objectStore("settings").put([board], "boards");
  for (const item of demoItems) {
    const prize = board.prizes.find((p) => p.id === item.id);
    goods.add({
      ...item,
      created: Date.parse(item.date),
      ...(item.id === demoItems[1].id
        ? { placement: null, favorite: true }
        : {}),
      ...(prize ? { boardId: board.id, drawn: !!prize.slot } : {}),
    });
  }
  goods.add({
    id: "sample-headphones",
    name: "체리 헤드폰 고양이 키링",
    category: "키링",
    photo: "/assets/headphone-cat.png",
    series: "나이트 플레이리스트",
    date: "2026-12-12",
    price: 19500,
    note: "팝업 첫날에 데려온 한정 컬러",
    mode: "keep",
    favorite: true,
    created: Date.parse("2026-12-12"),
    placement: demoItems[1].placement,
  });
  goods.add({
    id: "sample-tote",
    name: "리프 미니 에코백",
    category: "패브릭",
    photo: "/assets/tote.jpg",
    series: "그린 데이",
    date: "2026-11-03",
    price: 14000,
    note: "전시회 기념품 숍에서 구매",
    mode: "keep",
    favorite: false,
    placement: null,
    created: Date.parse("2026-11-03"),
  });
  const entries = tx.objectStore("entries");
  for (const [id, name, category, series, date, price, kind, note] of [
    [
      "album",
      "윈터 스페셜 앨범",
      "앨범",
      "오로라 · 하루",
      "2026-12-11",
      24800,
      "expense",
      "예약 구매 · 배송 기다리는 중",
    ],
    [
      "ticket",
      "별빛 콘서트 포토 티켓",
      "지류",
      "스타라이트 · 리루",
      "2026-11-29",
      5000,
      "expense",
      "공연장 부스에서 구입",
    ],
    [
      "sale",
      "중복 키링 판매",
      "키링",
      "포켓 프렌즈",
      "2026-12-06",
      9000,
      "income",
      "배송비 제외",
    ],
  ])
    entries.add({
      id: "sample-" + id,
      name,
      category,
      series,
      date,
      price,
      kind,
      note,
      created: Date.parse(date),
    });
}

const database = new Promise((resolve, reject) => {
  const open = indexedDB.open(
    sample ? "my-goods-sample" : "my-goods-device",
    2,
  );
  open.onupgradeneeded = (event) => {
    const db = open.result;
    if (!db.objectStoreNames.contains("goods"))
      db.createObjectStore("goods", { keyPath: "id" });
    if (!db.objectStoreNames.contains("settings"))
      db.createObjectStore("settings");
    db.createObjectStore("entries", { keyPath: "id" });
    if (sample && event.oldVersion === 0) seedSamples(open.transaction);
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
    let value, failure;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () =>
      reject(failure || new Error("기기에 저장하지 못했어요. 저장 공간을 확인해 주세요."));
    fn(
      store,
      (result) => {
        value = result;
      },
      tx,
      (error) => {
        failure = error;
        tx.abort();
      },
    );
  });
}

const participant = { id: "guest", name: "모모" };
// These sample prizes never enter the user's collection or ledger.
const retroGoods = demoItems.flatMap((g, i) =>
  Array.from({ length: [1, 2, 4, 6, 7, 10][i] }, (_, j) => ({
    id: "retro-" + g.id + "-" + j,
    name: g.name,
    photo: g.photo,
  })),
);
const sampleDrawTitle = "도전 뽑기";
function retroBoard() {
  const board = createBoard(
    initialProfile,
    { title: sampleDrawTitle, price: 1000, items: retroGoods.map((g) => g.id) },
    retroGoods,
  );
  board.id = "retro";
  for (const [user, slot, index] of [
    [{ id: "soda", name: "소다" }, 9, 0],
    [{ id: "mint", name: "민트" }, 17, 8],
    [{ id: "berry", name: "베리" }, 26, 20],
    [participant],
  ]) {
    updateBoard(board, user, { action: "apply" });
    const ticket = board.tickets.at(-1).id;
    updateBoard(board, initialProfile, { action: "accepted", ticket });
    if (slot)
      updateBoard(board, user, { action: "draw", ticket, slot }, () => index);
  }
  return board;
}
async function sampleBoards(path, method, data) {
  return transaction(
    ["goods", "settings"],
    "readwrite",
    (goods, finish, tx) => {
      const settings = tx.objectStore("settings");
      const collection = goods.getAll();
      const read = settings.get("boards");
      read.onsuccess = () => {
        const boards = read.result || [];
        const sampleDraw = boards.find((b) => b.id === "retro");
        if (sampleDraw && sampleDraw.title !== sampleDrawTitle) {
          sampleDraw.title = sampleDrawTitle;
          settings.put(boards, "boards");
        } else if (!sampleDraw) {
          boards.unshift(retroBoard());
          settings.put(boards, "boards");
        }
        const items = collection.result;
        if (method === "GET") {
          const list = boards.map((b) =>
            viewBoard(
              b,
              initialProfile,
              initialProfile.name,
              (id) =>
                items.find((i) => i.id === id)?.photo ||
                retroGoods.find((g) => g.id === id)?.photo ||
                "/assets/headphone-cat.png",
            ),
          );
          return finish(
            path === "requests" ? list.flatMap(ticketRequests) : list,
          );
        }
        let board;
        try {
          if (method === "POST") {
            board = createBoard(initialProfile, data, items);
            boards.unshift(board);
          } else {
            board = boards.find((b) => b.id === path.slice(7));
            if (!board) throw new Error("뽑기판을 찾을 수 없어요.");
            updateBoard(
              board,
              data.guest ? participant : initialProfile,
              data,
              (n) => Math.floor(Math.random() * n),
            );
          }
        } catch (e) {
          finish({ error: e.message });
          return;
        }
        for (const prize of board.prizes) {
          const g = items.find((item) => item.id === prize.id);
          if (g)
            goods.put({
              ...g,
              boardId: board.closed && !prize.slot ? null : board.id,
              drawn: !!prize.slot,
            });
        }
        settings.put(boards, "boards");
        finish({ id: board.id });
      };
    },
  ).then((value) => {
    if (value.error) throw new Error(value.error);
    return value;
  });
}

export async function deviceApi(path, method, data) {
  if (
    sample &&
    (path === "requests" || path === "boards" || path.startsWith("boards/"))
  )
    return sampleBoards(path, method, data);
  if (path === "categories") {
    const removing = method === "DELETE";
    return transaction(
      removing ? ["settings", "goods", "entries"] : "settings",
      method === "GET" ? "readonly" : "readwrite",
      (settings, finish, tx, abort) => {
        const read = settings.get("categories");
        read.onsuccess = () => {
          const custom = read.result || [];
          if (method === "GET") return finish(custom);
          if (method === "POST") {
            try {
              custom.push(categoryName(data.name, custom));
            } catch (error) {
              return abort(error);
            }
          } else if (removing && custom.includes(data.name)) {
            custom.splice(custom.indexOf(data.name), 1);
            for (const table of ["goods", "entries"]) {
              const cursor = tx.objectStore(table).openCursor();
              cursor.onsuccess = () => {
                const row = cursor.result;
                if (!row) return;
                if (row.value.category === data.name)
                  row.update({ ...row.value, category: "기타" });
                row.continue();
              };
            }
          } else return abort(new Error("카테고리를 찾을 수 없어요."));
          settings.put(custom, "categories");
          finish(custom);
        };
      },
    );
  }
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
