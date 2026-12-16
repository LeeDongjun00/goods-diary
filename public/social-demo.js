import { neighbors } from "./neighbors.js";
import { changePost, createPost, kinds, removePost, viewPost } from "./social-model.js";

const [tai, duel, shop, flower, wall] = neighbors.map(({ user }) => user);
const minute = 60000;

function examples(me, now) {
  return {
    club: [
      {
        author: tai, members: [duel, shop], image: "fd0",
        title: "디지몬 진화 도감 함께 채워요", topic: "디지몬",
        place: "서울 용산구 · 아이파크몰", capacity: 8,
        body: "매달 마지막 토요일에 만나요. 이번 달에는 파트너 디지몬과 진화체를 한 컷에 담아 봐요.",
        note: "이번에는 제가 워그레이몬을 가져갈게요. 아구몬 있는 분 계세요?",
      },
      {
        author: duel, members: [me, flower], image: "fd4",
        title: "듀얼 끝나고 카드 정리하는 밤", topic: "유희왕",
        place: "서울 마포구 · 홍대입구역", capacity: 6,
        body: "금요일 저녁에 만나 한 판씩 하고 바인더를 꾸며요. 처음 덱을 맞추는 분도 환영합니다.",
        note: "이번 주는 마법사 덱이에요. 여분 슬리브는 제가 챙길게요!",
      },
      {
        author: flower, members: [wall], image: "fd15",
        title: "나비저택 미니어처 공방", topic: "귀멸의 칼날",
        place: "대전 유성구 · 궁동", capacity: 5,
        body: "격주 일요일에 피규어 크기에 맞춰 작은 배경을 만들어요. 다음 주에는 등꽃 모형을 엮어요.",
        note: "시노부를 세울 바닥은 가로 10cm로 준비해 주세요.",
      },
    ],
    flash: [
      {
        author: shop, members: [tai], image: "fd8",
        title: "주술회전 팝업 같이 돌아요", topic: "주술회전",
        place: "서울 성동구 · 성수역 3번 출구", capacity: 4, endsAt: now + 42 * minute,
        body: "입구에서 모여서 굿즈 구경하고 근처 카페에서 랜덤 특전을 같이 열어요.",
      },
      {
        author: wall, members: [me, shop], image: "fd18",
        title: "조사병단 피규어 야외 촬영", topic: "진격의 거인",
        place: "수원 팔달구 · 화성행궁 광장", capacity: 5, endsAt: now + 196 * minute,
        body: "성벽을 배경으로 사진을 찍어요. 가벼운 스탠드와 개인 피규어만 챙겨 오세요.",
      },
      {
        author: duel, members: [tai], image: "fd5",
        title: "카이바 덱으로 한 판 하실 분", topic: "유희왕",
        place: "부산 부산진구 · 서면역", capacity: 3, endsAt: now + 1290 * minute,
        body: "매장 근처에서 만나 덱도 맞춰 보고 중복 카드도 교환해요. 마지막 한 자리 남았어요.",
      },
    ],
    feed: [
      {
        author: flower, image: "fd12", topic: "귀멸의 칼날",
        body: "네즈코의 분홍색이 잘 보이도록 선반 뒤에 연두색 종이를 대 봤어요. 옆자리엔 젠이츠를 세워 볼까 해요.",
      },
      {
        author: wall, image: "fd17", topic: "진격의 거인",
        body: "미카사를 마지막으로 파이널 시즌 한 줄 완성! 빨간 목도리 덕분에 멀리서도 바로 알아보겠어요.",
      },
      {
        author: tai, image: "fd2", topic: "디지몬",
        body: "오메가몬 망토가 생각보다 넓어서 옆자리를 비워 줬어요. 아래에서 올려다보는 각도가 제일 멋지네요.",
      },
      {
        author: shop, image: "cabinet", topic: "전시 팁",
        body: "아크릴 받침을 뒤쪽에 두니 작은 피규어도 얼굴이 전부 보여요. 다음에는 조명도 달아 보려고요.",
      },
    ],
    buy: [
      {
        author: shop, image: "fd10", topic: "주술회전",
        title: "이누마키 토게 넨도로이드 구해요", price: 45000, place: "서울 건대입구역",
        body: "개봉품도 괜찮아요. 교체용 얼굴과 주먹밥 파츠가 모두 있으면 좋겠어요.",
      },
      {
        author: tai, image: "fd1", topic: "디지몬",
        title: "메탈가루몬 디아츠 삽니다", price: 72000, place: "인천 부평역",
        body: "워그레이몬 옆에 놓으려고 해요. 관절 상태가 좋은 제품을 찾습니다.",
      },
      {
        author: me, image: "card", topic: "오로라",
        title: "하루 팬미팅 한정 포카 구해요", price: 12000, place: "반값택배",
        body: "바인더 한 칸이 비었어요. 앞면에 흠집이 없는 포카를 구합니다.",
        offer: [flower, "슬리브에 보관한 한 장 있어요. 배송비 포함 12,000원 어떠세요?"],
      },
    ],
    sell: [
      {
        author: duel, image: "fd6", topic: "유희왕",
        title: "블랙 매지션 걸 넨도로이드", price: 54000, place: "서울 합정역",
        body: "장식장에서만 전시했고 박스와 받침대가 있어요. 주말 직거래를 선호합니다.",
      },
      {
        author: wall, image: "fd19", topic: "진격의 거인",
        title: "장 키르슈타인 피규어 정리해요", price: 39000, place: "대구 동성로",
        body: "교체 파츠까지 전부 있어요. 바깥 상자 모서리에 작은 눌림이 있어 조금 낮춰 올려요.",
      },
      {
        author: me, image: "bunny", topic: "래빗 클럽",
        title: "딸기 리본 토끼 봉제인형", price: 24000, place: "서울 신촌역",
        body: "선물로 같은 인형이 생겨 여분을 보내요. 택은 그대로 달려 있어요.",
        offer: [shop, "토요일 오후 신촌역에서 24,000원에 받을 수 있을까요?"],
      },
    ],
    swap: [
      {
        author: flower, image: "fd13", topic: "귀멸의 칼날",
        title: "젠이츠를 이노스케로 교환해요", place: "서울 잠실역",
        body: "젠이츠 개봉품을 가지고 있어요. 받침과 부속품이 있는 이노스케와 맞교환하고 싶어요.",
      },
      {
        author: shop, image: "fd9", topic: "주술회전",
        title: "후시구로 메구미 → 이타도리 유지", place: "부산 센텀시티역",
        body: "중복으로 구한 메구미를 유지로 바꿔요. 둘 다 같은 시리즈의 넨도로이드로 구해요.",
      },
      {
        author: me, image: "pin", topic: "래빗 클럽",
        title: "체리 배지를 딸기 배지로 교환해요", place: "편의점 택배",
        body: "랜덤 배지에서 체리가 두 번 나왔어요. 같은 시즌 딸기 무늬를 찾고 있어요.",
        offer: [tai, "저는 딸기가 중복이에요. 미개봉끼리 하나씩 바꿔요!"],
      },
    ],
  };
}

function seed(kind, me, now) {
  return examples(me, now)[kind].map(({ author, members, image, note, offer, ...data }, i) => {
    const time = now - (i + 1) * 17 * minute;
    const post = createPost(author, { kind, ...data }, time, kind + "-demo-" + i);
    for (const member of members || [])
      changePost(post, member, { action: "join" }, time + minute);
    if (note) changePost(post, author, { action: "note", message: note }, time + 2 * minute);
    if (offer) changePost(post, offer[0], { action: "offer", message: offer[1] }, time + 3 * minute);
    return { ...post, exampleImage: image };
  });
}

const photoTitles = [
  "네즈코 뒤에 색지 한 장 깔아봤어요",
  "드디어 104기 한 줄 완성",
  "오메가몬 망토가 선반을 다 먹네요",
  "뒷줄 피규어도 얼굴 보이게 세우는 법",
];

function addNews(posts, now) {
  const stories = [
    [duel, "포카 바인더 세로로 꽂아 두시는 분?",
      "이번에 9칸짜리로 갈아탔는데 세워 두니까 맨 뒤 속지가 자꾸 휘어요. 다들 눕혀 두시나요? 책장에 자리가 딱 한 칸 남아서 고민 중이에요.",
      [[shop, "저는 맨 뒤에 두꺼운 보강판 하나 넣었어요. 속지 덜 찼을 때 특히 괜찮더라고요."],
       [duel, "아 보강판! 집에 남는 게 있는데 오늘 해볼게요."]]],
    [shop, "성수 팝업 줄 서기 전에 보세요",
      "입구가 두 군데예요. 굿즈만 살 거면 카페 쪽 말고 골목 안쪽으로 가시면 돼요. 전 카페 줄에서 15분 기다리다 옮겼습니다 ㅠㅠ",
      [[flower, "주말에 가려고 저장해 뒀어요. 감사합니다!"]]],
    [tai, "다들 피규어 박스 어디까지 보관하세요?",
      "본체보다 빈 박스가 자리를 더 많이 차지하기 시작했어요. 이사할 때 한 번 살렸다고 못 버리는 중인데 이번 주엔 진짜 정리해야겠어요.",
      [[wall, "저는 교체 파츠 많은 것만 남겼어요. 작은 부품은 지퍼백에 이름 적어 두고요."]]],
  ];
  for (const post of posts) {
    const index = /^feed-demo-([0-3])$/.exec(post.id)?.[1];
    if (index !== undefined && !post.title) post.title = photoTitles[index];
  }
  stories.forEach(([author,title,body,replies],i)=>{
    const id="feed-text-"+i;
    if(posts.some(p=>p.id===id))return;
    const created=now-(i*34+10)*minute;
    const post=createPost(author,{kind:"feed",title,body},created,id);
    replies.forEach(([writer,message],j)=>changePost(post,writer,
      {action:"comment",message},created+(j+1)*3*minute));
    posts.push(post);
  });
  posts.sort((a,b)=>b.created-a.created);
}

const figures = new Map(neighbors.flatMap(({ items }) => items.map(item => [item.photoKey, item])));
const assets = new Set(["cabinet", "card", "bunny", "pin"]);

function preview({ exampleImage, ...post }, me, now) {
  const view = viewPost(post, me, now);
  if (view.owner === me.id) view.ownerName = me.name;
  // Old sample posts predate author IDs. Only use the built-in writers for seeded replies.
  if (/^feed-text-[0-2]$/.test(post.id)) {
    const authors = [[shop, duel], [flower], [wall]][Number(post.id.at(-1))];
    authors.forEach((author,i) => {
      const c = view.comments?.[i];
      if (c && !c.author && c.name === author.name) c.author = author.id;
    });
  }
  if (post.id.startsWith("club-demo-") && view.notes[0]?.name === post.ownerName)
    view.notes[0].author ??= post.owner;
  for (const entry of [...(view.comments || []), ...view.notes, ...view.offers]) {
    if (!entry.author && !entry.sender) entry.author = me.id;
    if ((entry.author || entry.sender) === me.id) entry.name = me.name;
  }
  const figure = figures.get(exampleImage);
  if (figure) return { ...view, photo: figure.photo, photoFit: "contain" };
  if (assets.has(exampleImage)) view.photo = "/assets/" + exampleImage + ".jpg";
  return view;
}

export function socialDemo(transaction, profile, path, method, data) {
  const target = path.slice("social/".length);
  const creating = path === "social" && method === "POST";
  const kind = creating ? data?.kind : method === "GET" ? target : target.split("-")[0];
  if (!kinds.includes(kind)) throw new Error("게시판을 찾을 수 없어요.");
  return transaction("settings", "readwrite", (store, finish, tx, abort) => {
    const key = "social-v1-" + kind;
    const current = store.get("profile");
    const news = kind === "feed" ? store.get("news-examples-v1") : null;
    const read = store.get(key);
    read.onsuccess = () => {
      try {
        const me = { id: profile.id, name: current.result?.name || profile.name };
        const now = Date.now();
        const posts = read.result ?? seed(kind, me, now);
        const upgrade = news && !news.result;
        if (upgrade) {
          if (profile.id === "sample-device" || !read.result) addNews(posts, now);
          store.put(true, "news-examples-v1");
        }
        if (method === "GET") {
          if (!read.result || upgrade) store.put(posts, key);
          return finish({ now, posts: posts.map(post => preview(post, me, now)) });
        }
        let id = target;
        if (creating) {
          id = kind + "-" + crypto.randomUUID();
          posts.unshift(createPost(me, data, now, id));
        } else {
          const index = posts.findIndex(post => post.id === target);
          if (index < 0) throw new Error("게시글을 찾을 수 없어요.");
          if (method === "PATCH") changePost(posts[index], me, data, now);
          else if (method === "DELETE") {
            removePost(posts[index], me);
            posts.splice(index, 1);
          } else throw new Error("지원하지 않는 요청입니다.");
        }
        store.put(posts, key);
        finish({ id });
      } catch (error) {
        abort(error);
      }
    };
  });
}
