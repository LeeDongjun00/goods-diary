export function record(item, goods) {
  const {name,category,series="",price,date,note=""} = item;
  const common = {name,category,series,price,date,note};
  if (!goods) return {...common,kind:item.kind};
  const p = item.placement;
  return {...common,kind:"goods",displaySize:item.displaySize ?? "medium",
    favorite:!!item.favorite,placement:p ? {x:p.x,y:p.y,size:p.size} : null,
    photo:item.photo || null};
}

export function room({pickId="",shelfRows=2,decor="plain",props=[],theme="oak"}) {
  return {pickId,shelfRows,decor,props:props.map(({kind,x,row})=>({kind,x,row})),theme};
}
