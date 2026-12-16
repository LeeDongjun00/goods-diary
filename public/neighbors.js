const collections = [
  {
    slug: "luna",
    level: 12,
    pick: 2,
    theme: "oak",
    bio: "어릴 때 못 산 오메가몬, 드디어 가운데 자리 차지!",
    layout: [
      [25, 0, "large"],
      [72, 0, "large"],
      [50, 1, "large"],
      [76, 1, "medium"],
    ],
    props: [
      ["clock", 49, 0],
      ["plant", 12, 1],
      ["books", 29, 1],
    ],
    name: "태일이네",
    roomName: "디지몬 · 진화의 순간",
    series: "디지몬",
    decor: "sunny",
    color: "#16467b",
    accent: "#ffcd58",
    symbol:
      "M80 74h26v20h-26zm-34 26h26v26H46zm68 0h26v26h-26zm-34 32h26v26H80zm-4-34h34v30H76z",
    figures: [
      ["워그레이몬", "용기의 문장을 떠올리며 첫 칸에 세웠어요."],
      ["메탈가루몬", "차가운 푸른색이라 금빛 워그레이몬 옆에 잘 어울려요."],
      ["오메가몬", "두 친구가 합체하는 장면을 생각하며 아래 칸에 모셨어요."],
      ["듀크몬", "테이머즈를 다시 보고 수집한 붉은 망토의 기사예요."],
    ],
  },
  {
    slug: "momo",
    level: 19,
    pick: 0,
    theme: "clay",
    bio: "주말엔 듀얼하러 가요. 초판 카드도 조금씩 모으는 중 🃏",
    layout: [
      [37, 0, "large"],
      [62, 0, "large"],
      [25, 1, "medium"],
      [48, 1, "large"],
    ],
    props: [
      ["books", 13, 0],
      ["plant", 86, 0],
      ["lamp", 80, 1],
    ],
    name: "드로우",
    roomName: "유희왕 · 오늘의 듀얼",
    series: "유희왕",
    decor: "night",
    color: "#452664",
    accent: "#ffd77c",
    symbol:
      "M94 64l50 48-50 48-50-48zm0 17-32 31 32 31 32-31zm0 15 16 16-16 16-16-16z",
    figures: [
      ["어둠의 유희", "듀얼을 시작하는 순간처럼 카이바와 나란히 놓았어요."],
      [
        "카이바 세토",
        "흰 코트의 실루엣 때문에 제일 먼저 눈에 들어온 친구예요.",
      ],
      ["블랙 매지션 걸", "마법사 덱을 처음 모으던 날을 떠올리게 해요."],
      [
        "어둠의 바쿠라",
        "천년 아이템을 모으는 마음으로 듀얼리스트를 한 명씩 데려왔어요.",
      ],
    ],
  },
  {
    slug: "sora",
    level: 8,
    pick: 2,
    theme: "sage",
    bio: "토게 최애 🍙 팝업에서 데려온 애들만 한 칸 따로 뒀어요.",
    layout: [
      [45, 1, "medium"],
      [66, 1, "medium"],
      [47, 0, "large"],
      [24, 1, "medium"],
    ],
    props: [
      ["lamp", 18, 0],
      ["frame", 78, 0],
      ["books", 87, 1],
    ],
    name: "고전매점",
    roomName: "주술회전 · 방과 후",
    series: "주술회전",
    decor: "sunny",
    color: "#23273e",
    accent: "#ff9387",
    symbol:
      "M49 110q42-58 91 0-40 60-91 0zm15 0q28 37 60 0-29-37-60 0zm30-17 14 17-14 17-14-17z",
    figures: [
      [
        "이타도리 유지",
        "분홍 머리가 돋보이도록 짙은 교복의 친구와 한 줄에 놓았어요.",
      ],
      ["후시구로 메구미", "옥견을 부르는 장면이 제일 좋아요."],
      ["이누마키 토게", "주먹밥을 볼 때마다 생각나는 선배. 오늘은 연어!"],
      ["쵸소", "동생을 아끼는 마음에 반해 컬렉션에 추가했어요."],
    ],
  },
  {
    slug: "min",
    level: 14,
    pick: 3,
    theme: "ribbon",
    bio: "보라색만 보면 시노부 생각부터 나요 🦋",
    layout: [
      [66, 0, "large"],
      [56, 1, "medium"],
      [33, 1, "medium"],
      [33, 0, "large"],
    ],
    props: [
      ["plant", 12, 0],
      ["clock", 85, 0],
      ["lamp", 81, 1],
    ],
    name: "등꽃마을",
    roomName: "귀멸의 칼날 · 나비저택",
    series: "귀멸의 칼날",
    decor: "garden",
    color: "#34554e",
    accent: "#ffd0db",
    symbol: "M94 113Q32 44 56 109Q27 165 94 113Q152 172 133 111Q154 48 94 113Z",
    figures: [
      [
        "카마도 네즈코",
        "분홍빛 기모노 무늬를 가까이서 보고 싶어서 데려왔어요.",
      ],
      ["아가츠마 젠이츠", "노란 하오리가 전시룸을 환하게 밝혀 줘요."],
      [
        "하시비라 이노스케",
        "멧돼지 가면 하나만으로도 한눈에 알아볼 수 있어요.",
      ],
      [
        "코쵸우 시노부",
        "나비 무늬를 좋아해서 나비저택의 마지막 칸을 비워 두었어요.",
      ],
    ],
  },
  {
    slug: "yuzu",
    level: 23,
    pick: 2,
    theme: "oak",
    bio: "리바이로 입덕해서 104기까지… 다음 자리는 한지 몫.",
    layout: [
      [51, 1, "large"],
      [28, 1, "medium"],
      [65, 0, "large"],
      [76, 1, "medium"],
    ],
    props: [
      ["frame", 19, 0],
      ["books", 37, 0],
      ["plant", 88, 0],
    ],
    name: "성벽너머",
    roomName: "진격의 거인 · 조사병단",
    series: "진격의 거인",
    decor: "night",
    color: "#3c4440",
    accent: "#deb97c",
    symbol:
      "M40 141V86h17v14h17V76h16v24h15V76h16v24h14V86h15v55zM87 141v-16a9 9 0 0 1 18 0v16z",
    figures: [
      ["에렌 예거", "파이널 시즌의 긴 머리 모습도 꼭 모으고 싶었어요."],
      ["미카사 아커만", "다시 만난 두 친구를 같은 선반에 올려두었어요."],
      ["리바이", "조사병단 컬렉션을 시작하게 만든 첫 번째 피규어예요."],
      ["장 키르슈타인", "동료들과 함께 있을 때 더 멋진 104기 훈련병이에요."],
    ],
  },
];

function poster(room, title, index) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 190 240" width="380" height="480">
    <rect width="190" height="240" rx="12" fill="${room.color}"/>
    <g fill="${room.accent}">
      <rect x="8" y="8" width="174" height="224" rx="8" fill="none" stroke="${room.accent}" stroke-width="2"/>
      <circle cx="95" cy="112" r="60" fill="none" stroke="${room.accent}" stroke-width="2"/>
      <path d="${room.symbol}" fill-rule="evenodd"/>
      <g text-anchor="middle" font-family="sans-serif" font-weight="bold">
        <text x="95" y="35" font-size="16">${room.series} · 0${index + 1}</text>
        <text x="95" y="210" font-size="18">${title}</text>
      </g>
    </g></svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

const availability = {
  "local-luna-1": "sell",
  "local-sora-2": "sell",
  "local-min-0": "trade",
  "local-momo-2": "trade",
  "local-yuzu-2": "sell",
};

export const neighbors = collections.map((room, group) => {
  const { slug, name, roomName, decor, series } = room;
  const id = "local-" + slug;
  return {
    user: {
      id,
      name,
      roomName,
      decor,
      series,
      theme: room.theme,
      level: room.level,
      bio: room.bio,
      pick: room.pick,
      props: room.props.map(([kind, x, row]) => ({ kind, x, row })),
      public: true,
      local: true,
    },
    items: room.figures.map(([title, caption], i) => ({
      id: id + "-" + i,
      name: title + " 피규어",
      category: "피규어",
      series,
      caption,
      photoKey: "fd" + (group * 4 + i),
      photo: poster(room, title, i),
      mode: availability[id + "-" + i] ?? "keep",
      displaySize: room.layout[i][2],
      placement: {
        x: room.layout[i][0],
        y: room.layout[i][1] ? 74 : 35,
        size: 18,
      },
    })),
  };
});

export function loadFandom(photos) {
  for (const { items } of neighbors) {
    for (const item of items) {
      const data = photos?.[item.photoKey];
      if (
        typeof data === "string" &&
        /^data:image\/(webp|jpeg|png);base64,/.test(data)
      )
        item.photo = data;
    }
  }
}
