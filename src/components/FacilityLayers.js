import React, { useEffect, useRef, useState } from "react";
import { colors, rowHeight } from "../theme";
import { CONTROL_WIDTH } from "./PinFilter";
/*
  **지도 서비스(시설물관리)와 같은 아이콘**을 쓴다(2026-11-27 사용자 요청) —
  같은 데이터인데 사이트마다 그림이 다르면 같은 것이라는 게 읽히지 않는다.
  원본은 `sj-lab-mapservice/images/icon/` 이고, 웹팩이 번들에 글자로 넣는다(합쳐 12KB).
*/
import iconConvenience from "../assets/facility-icons/convenienceStore.png";
import iconBus from "../assets/facility-icons/busStop.png";
import iconPharmacy from "../assets/facility-icons/pharmacy.png";
import iconHospital from "../assets/facility-icons/hospital.png";
import iconOffice from "../assets/facility-icons/governmentOffice.png";
import iconCctv from "../assets/facility-icons/cctv.png";
/* 지도 서비스에 없던 그림은 같은 크기(32px)·같은 톤으로 새로 그렸다(2026-12-09 ~ 12-10) */
import iconSchool from "../assets/facility-icons/school.png";
import iconPark from "../assets/facility-icons/park.png";
import iconDaycare from "../assets/facility-icons/daycare.png";
import iconLibrary from "../assets/facility-icons/library.png";
import iconMarket from "../assets/facility-icons/market.png";
import iconMart from "../assets/facility-icons/mart.png";

/**
 * 지도 위 <b>주변시설 레이어 켜고 끄기</b>(2026-11-27 사용자 요청) — 배경지도·조건 아래.
 *
 * <p>편의점·버스정류장·약국·병원·관공서·CCTV 는 지도 서비스가 공공데이터에서 모아
 * <b>같은 DB</b> 에 쌓아 둔 것이다. 부동산 지도는 그것을 <b>읽기만</b> 한다 — 새로 수집하지도
 * 외부 API 를 부르지도 않는다.
 *
 * <p><b>처음에는 다 꺼 둔다.</b> 아파트를 보러 온 화면이라 시설 점이 먼저 깔리면 단지 말풍선이
 * 묻힌다. 필요할 때만 한두 가지를 켜는 쪽이 맞다.
 *
 * <p><b>켠 것이 없으면 조회가 DB 까지 가지 않는다</b>(서버가 빈 목록으로 바로 답한다).
 * 그래서 평소에는 지도를 움직여도 비용이 없다.
 *
 * @param kinds   켜 둔 종류 목록(App 이 들고 있다 — 지도 레이어도 같은 값을 본다)
 * @param counts  지금 화면에 그려진 종류별 점 수. 몇 개가 보이는지 알려 준다
 * @param ready   서버가 지도 데이터를 읽을 수 있는 상태인지. false 면 단추를 그리지 않는다
 * @param availableKinds 서버가 지금 켤 수 있다고 알려 준 종류(`/estate/status`). 모르면 null —
 *                 그때는 <b>나중에 생긴 종류만</b> 숨긴다(옛 서버에 붙어도 나머지는 그대로 쓴다)
 */
function FacilityLayers({ kinds, onChange, counts, ready, zoomEnough, availableKinds }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => {
      if (boxRef.current && !boxRef.current.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // 권한이 없으면(스크립트 미실행) 단추 자체를 두지 않는다 — 눌러도 안 되는 단추를 두지 않는다
  if (!ready) return null;

  const on = kinds || [];
  // 서버가 알려 준 목록이 있으면 그것만, 없으면 나중에 생긴 종류만 뺀다
  const shown = Array.isArray(availableKinds)
    ? FACILITY_KINDS.filter((item) => availableKinds.indexOf(item.id) !== -1)
    : FACILITY_KINDS.filter((item) => !item.needsServer);
  const groups = groupFacilityKinds(shown);
  const toggle = (id) =>
    onChange(on.indexOf(id) === -1 ? on.concat(id) : on.filter((one) => one !== id));
  /*
    묶음 토글: **하나라도 꺼져 있으면 전부 켜고**, 전부 켜져 있을 때만 끈다.
    "일부 켜짐" 에서 끄는 쪽으로 가면 방금 켠 것이 사라져 눌린 느낌이 거꾸로 온다.
  */
  const toggleGroup = (ids) => {
    const allOn = ids.every((id) => on.indexOf(id) !== -1);
    if (allOn) {
      onChange(on.filter((id) => ids.indexOf(id) === -1));
      return;
    }
    onChange(on.concat(ids.filter((id) => on.indexOf(id) === -1)));
  };

  return (
    <div style={open ? wrapOpenStyle : wrapStyle} ref={boxRef}>
      <button
        type="button"
        style={on.length > 0 ? buttonOnStyle : buttonStyle}
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        title="편의점·버스·병원 같은 주변 시설을 지도에 켭니다"
      >
        <img src={iconConvenience} alt="" style={buttonIconStyle} draggable={false} />
        <span>주변시설</span>
        {on.length > 0 && (
          <span style={countStyle} aria-label={`${on.length}개 켜짐`}>
            {on.length}
          </span>
        )}
      </button>

      {open && (
        <div style={panelStyle}>
          <div style={headStyle}>
            <span style={headTitleStyle}>주변시설</span>
            {on.length > 0 && (
              <button type="button" style={clearStyle} onClick={() => onChange([])}>
                모두 끄기
              </button>
            )}
          </div>

          <div style={listStyle}>
            {groups.map((group) => {
              const ids = group.items.map((item) => item.id);
              const onCount = ids.filter((id) => on.indexOf(id) !== -1).length;
              return (
                <div key={group.id} style={groupStyle}>
                  {/*
                    묶음 이름이 곧 단추다 — 누르면 그 묶음을 통째로 켜고, 다 켜져 있으면 끈다.
                    묶음 안에 종류가 하나뿐이면(교육·녹지) 머리말만 두고 단추 구실은 그대로 둔다.
                  */}
                  <button
                    type="button"
                    style={onCount > 0 ? groupHeadOnStyle : groupHeadStyle}
                    onClick={() => toggleGroup(ids)}
                    aria-pressed={onCount === ids.length}
                    title={
                      onCount === ids.length
                        ? `${group.label} 전부 끄기`
                        : `${group.label} 전부 켜기`
                    }
                  >
                    <span>{group.label}</span>
                    <span style={groupNumStyle}>
                      {onCount > 0 ? `${onCount}/${ids.length}` : ids.length}
                    </span>
                  </button>

                  {group.items.map((item) => {
                    const checked = on.indexOf(item.id) !== -1;
                    const count = counts ? counts[item.id] : null;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        style={checked ? itemOnStyle : itemStyle}
                        onClick={() => toggle(item.id)}
                        aria-pressed={checked}
                      >
                        <img src={item.img} alt="" style={iconStyle} draggable={false} />
                        <span style={labelStyle}>{item.label}</span>
                        {/* 켜 둔 것만 개수를 적는다 — 꺼 둔 종류는 셀 이유가 없다 */}
                        {checked && count != null && <span style={numStyle}>{count}</span>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/*
            배율이 낮으면 켜도 그리지 않는다(아파트 핀과 같은 선). 시·도가 다 보이는 화면에
            점을 뿌리면 수천 개가 겹쳐 아무것도 읽히지 않고 지도만 느려진다 — **얼마나 당겨야
            하는지를 핀으로 말해 준다**(숫자로 적으면 사람이 가늠할 수 없다).
          */}
          {on.length > 0 && !zoomEnough && (
            <p style={hintStyle}>아파트 핀이 보이는 정도까지 확대하면 표시됩니다.</p>
          )}
          {on.length === 0 && (
            <p style={hintStyle}>켠 종류만 지도에 올라옵니다. 아파트가 가려지지 않게 기본은 꺼 둡니다.</p>
          )}
        </div>
      )}
    </div>
  );
}

export default FacilityLayers;

/*
  종류·색·아이콘의 **단일 출처**. 지도에 찍는 점 색도 이 값을 그대로 쓴다
  (`EstateMap` 이 가져다 쓴다) — 두 곳에 적어 두면 범례와 지도 색이 어긋난다.

  색은 단지 말풍선(남색·노랑·하늘·청록)과 겹치지 않는 쪽으로 골랐다.
*/
export const FACILITY_KINDS = [
  { id: "bus_stop_info", label: "버스정류장", img: iconBus, group: "transit" },
  /* CCTV 는 고속도로·국도 카메라라 생활 시설이 아니라 **교통**이다(누르면 영상이 나온다) */
  { id: "cctv_info", label: "CCTV", img: iconCctv, group: "transit" },
  { id: "hospital", label: "병원", img: iconHospital, group: "care" },
  { id: "pharmacy", label: "약국", img: iconPharmacy, group: "care" },
  /*
    학교(2026-12-09). **표가 나중에 생겨 서버에 없을 수 있다** — 그래서 `needsServer` 를 달고,
    서버가 "쓸 수 있는 종류" 에 넣어 줄 때만 단추를 그린다(`availableKinds`).
    모르는 서버(옛 배포)라면 숨기는 쪽이 맞다 — 눌러도 아무것도 안 나오는 단추보다 낫다.
  */
  { id: "school", label: "학교", img: iconSchool, group: "edu", needsServer: true },
  /* 어린이집은 **초등학교 들어가기 전** 아이를 키우는 집의 1순위라 교육 묶음에 함께 둔다 */
  { id: "daycare", label: "어린이집", img: iconDaycare, group: "edu", needsServer: true },
  { id: "library", label: "도서관", img: iconLibrary, group: "edu", needsServer: true },
  { id: "convenience_store", label: "편의점", img: iconConvenience, group: "life" },
  { id: "government_office", label: "관공서", img: iconOffice, group: "life" },
  /*
    대형마트는 **전국을 아우르는 공개 데이터가 없어**(지자체마다 따로) 전통시장을 쓴다.
    표가 나중에 생겼으므로 학교·공원과 같이 `needsServer` 를 단다.
  */
  { id: "market", label: "전통시장", img: iconMarket, group: "life", needsServer: true },
  /* 대규모·준대규모점포(대형마트·백화점·복합쇼핑몰·SSM, 2026-12-24 — 행정안전부 생활 대규모점포 조회서비스) */
  { id: "mart", label: "대형마트·백화점", img: iconMart, group: "life", needsServer: true },
  /*
    공원(2026-12-10). 학교와 같다 — 표가 나중에 생겼으므로 `needsServer` 를 달고 서버가
    "쓸 수 있는 종류" 에 넣어 줄 때만 단추를 그린다. 누르면 공원명·구분·면적·놀이시설이 뜬다.
  */
  { id: "park", label: "공원", img: iconPark, group: "green", needsServer: true },
];

/*
  **묶음(카테고리)**(2026-12-10 사용자 요청). 종류가 8가지가 되자 한 줄로 늘어선 목록에서
  무엇이 무엇인지 찾기 어려워졌다 — 집을 고르는 사람은 "교통이 어떤가" · "학군이 어떤가" 처럼
  **묶음 단위로** 보기 때문이다.

  <p><b>묶음 이름을 누르면 그 묶음을 통째로</b> 켜고 끈다. 하나하나 누르게 하면 교통을
  보려고 단추를 두세 번 눌러야 한다.

  <p><b>순서가 곧 화면 순서다.</b> 집을 고를 때 먼저 보는 것(교통 · 의료 · 학군)을 위에 둔다.
  여기에 없는 묶음(`group` 이 안 달린 종류)은 맨 아래 "그 밖" 으로 모인다 — 새 종류를 넣다가
  묶음을 빠뜨려도 **단추가 사라지지 않게** 하기 위한 대비다.
*/
export const FACILITY_GROUPS = [
  { id: "transit", label: "교통" },
  { id: "care", label: "의료" },
  { id: "edu", label: "교육" },
  { id: "life", label: "생활·편의" },
  { id: "green", label: "녹지" },
  { id: "etc", label: "그 밖" },
];

/** 보이는 종류를 묶음 순서대로 모은다. 빈 묶음은 아예 내놓지 않는다(머리말만 남으면 더 혼란하다). */
export function groupFacilityKinds(items) {
  const known = {};
  FACILITY_GROUPS.forEach((group) => {
    known[group.id] = [];
  });
  items.forEach((item) => {
    const key = item.group && known[item.group] ? item.group : "etc";
    known[key].push(item);
  });
  return FACILITY_GROUPS.filter((group) => known[group.id].length > 0).map((group) => ({
    ...group,
    items: known[group.id],
  }));
}

/* 조건과 **같은 폭·높이·테두리**로 맞춘다(폭은 `PinFilter` 가 가진 값 하나를 함께 쓴다). */
const wrapStyle = { position: "relative", display: "flex", justifyContent: "flex-end" };

// 열려 있을 때는 위로 — 형제 단추에 펼친 목록이 가리지 않게
const wrapOpenStyle = { ...wrapStyle, zIndex: 40 };

const buttonStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.35rem",
  height: rowHeight,
  width: CONTROL_WIDTH,
  justifyContent: "flex-start",
  boxSizing: "border-box",
  padding: "0 0.75rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  background: colors.surface,
  color: colors.textSoft,
  fontSize: "0.82rem",
  fontWeight: 500,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
  // 조건과 같은 그림자 — 지도 위에 뜬 것처럼 보이게
  boxShadow: colors.shadowSoft,
};

// 켠 것이 있을 때만 테두리·글자를 밝게 — 조건 단추와 같은 규칙이다
const buttonOnStyle = {
  ...buttonStyle,
  border: `1px solid ${colors.accent}`,
  color: colors.accent,
};

const buttonIconStyle = { width: "16px", height: "16px", objectFit: "contain", flexShrink: 0 };

const countStyle = {
  marginLeft: "auto",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minWidth: "1.05rem",
  height: "1.05rem",
  padding: "0 0.25rem",
  borderRadius: "999px",
  background: colors.accentSoft,
  color: colors.accent,
  fontSize: "0.66rem",
  fontWeight: 700,
};

// 오른쪽 끝을 맞춰 아래로 연다 — 왼쪽을 맞추면 지도 밖으로 잘린다(조건과 같은 규칙)
const panelStyle = {
  position: "absolute",
  top: "calc(100% + 0.5rem)",
  right: 0,
  width: "min(15rem, calc(100vw - 6rem))",
  padding: "0.7rem 0.75rem 0.75rem",
  borderRadius: "12px",
  background: colors.surfaceSolid,
  border: `1px solid ${colors.line}`,
  boxShadow: colors.shadow,
  zIndex: 30,
};

const headStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.5rem",
  marginBottom: "0.45rem",
};

const headTitleStyle = { fontSize: "0.82rem", fontWeight: 700, color: colors.text };

const clearStyle = {
  border: "none",
  background: "transparent",
  color: colors.accent,
  fontSize: "0.72rem",
  fontFamily: "inherit",
  cursor: "pointer",
  padding: 0,
};

/*
  묶음이 생겨 목록이 길어졌다(8종류 + 머리말 5줄). **폰에서 화면을 넘지 않게** 높이를 묶고
  그 안에서만 스크롤한다 — 넘치면 패널이 지도 밖으로 자라 아래쪽 종류를 누를 수 없다.
*/
const listStyle = {
  display: "flex",
  flexDirection: "column",
  gap: "0.35rem",
  /*
    **종류를 늘릴 때마다 여기를 함께 올릴 것.** 24rem 은 8종류에 한 줄이 모자라 공원이
    잘렸고(2026-12-10 실측), 11종류가 되자 28rem 에서 또 잘렸다 — 머리말 5줄까지
    16줄이다. 큰 화면에서는 스크롤 없이 다 보이게 두고, 좁은 화면만 70vh 로 자른다.
  */
  maxHeight: "min(70vh, 40rem)",
  overflowY: "auto",
  // 스크롤이 생겼을 때 오른쪽 테두리에 글자가 닿지 않게
  paddingRight: "0.15rem",
};

const groupStyle = { display: "flex", flexDirection: "column", gap: "0.2rem" };

/* 머리말은 종류 단추보다 작고 조용하게 — 누를 수 있다는 것만 알 정도로 */
const groupHeadStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.4rem",
  width: "100%",
  boxSizing: "border-box",
  padding: "0.15rem 0.2rem 0.15rem 0.1rem",
  border: "none",
  background: "transparent",
  color: colors.textFaint,
  fontFamily: "inherit",
  fontSize: "0.7rem",
  fontWeight: 700,
  letterSpacing: "0.02em",
  textAlign: "left",
  cursor: "pointer",
};

const groupHeadOnStyle = { ...groupHeadStyle, color: colors.accent };

const groupNumStyle = { fontSize: "0.66rem", fontWeight: 600, fontVariantNumeric: "tabular-nums" };

const itemStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  width: "100%",
  boxSizing: "border-box",
  padding: "0.35rem 0.45rem",
  borderRadius: "8px",
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  color: colors.textSoft,
  fontFamily: "inherit",
  textAlign: "left",
  cursor: "pointer",
};

const itemOnStyle = {
  ...itemStyle,
  border: `1px solid ${colors.accent}`,
  background: colors.accentSoft,
  color: colors.text,
};

// 지도에 찍히는 그림과 **같은 아이콘** — 목록이 곧 범례가 된다
const iconStyle = { width: "18px", height: "18px", objectFit: "contain", flexShrink: 0 };

const labelStyle = { fontSize: "0.78rem", flex: 1, minWidth: 0 };

const numStyle = {
  fontSize: "0.7rem",
  color: colors.textFaint,
  fontVariantNumeric: "tabular-nums",
};

const hintStyle = {
  margin: "0.5rem 0 0",
  fontSize: "0.7rem",
  lineHeight: 1.5,
  color: colors.textFaint,
};
