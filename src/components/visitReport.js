import { fetchReview, fetchReviewFileBlob, formatManwon } from "../api";
import { REVIEW_ITEMS } from "../reviewItems";
import { askingRef, listingPlace, listingsOf } from "../askingRef";

/*
  **임장 보고서 한 장**(2026-12-04 사용자 요청).

  현장에서 매긴 점수와 사진은 화면 안에만 있어, 같이 보러 간 사람에게 보여 주거나 나중에
  모아 보려면 일일이 다시 열어야 했습니다. 한 장으로 뽑아 인쇄하거나 PDF 로 저장합니다.

  **왜 새 창에 그려 인쇄하는가**
  - 이 저장소는 **CSS 파일도 라이브러리도 들이지 않는 것이 규칙**입니다(인라인 스타일 + SVG).
    PDF 만드는 라이브러리를 넣으면 번들이 수백 KB 늘고, 한글 글꼴까지 따로 실어야 합니다.
  - 브라우저 인쇄는 **"PDF 로 저장" 이 이미 들어 있습니다.** 종이로 뽑는 사람도 그대로 씁니다.
  - 지금 화면에 인쇄용 규칙을 끼워 넣으면 **본문 전체를 숨기는 CSS** 가 필요해집니다.
    새 창은 그 보고서만 들어 있어 섞일 것이 없습니다.

  **사진은 글자로 바꿔 넣습니다**(data URL). 첨부는 토큰이 있어야 받을 수 있어 새 창이
  주소만으로는 못 가져옵니다. 그래서 이 창에서 받아 글자로 바꾼 뒤 보고서에 넣습니다.
  동영상은 종이에 담을 수 없으므로 **개수만** 적습니다.
*/

const MAX_PHOTOS = 8;
// 여러 단지를 묶을 때는 단지당 4장 — 네 단지면 사진만 32장이라 받는 데도 오래 걸리고
// 글자로 바꾼 보고서가 수십 MB 가 된다.
const MAX_PHOTOS_BUNDLE = 4;

/**
 * 보고서 한 장의 **생김새**. 한 단지짜리와 여러 단지짜리가 같은 것을 쓴다 —
 * 두 벌로 두면 한쪽만 고쳐져 색과 여백이 갈린다.
 */
const STYLES = `
  /*
    **사이트와 같은 색 · 구성으로 맞춘 보고서**(2026-12-08 사용자 요청).

    머리말은 사이트 헤더와 같은 남색 띠(linear-gradient 120deg #0b1424 → #142440 → #1b3159)이고
    강조색도 같은 파랑(#2563eb → #1d4ed8), 별은 사이트의 노랑을 쓴다.
    **보고서 종이는 사이트 바탕(남색) 위에 놓인다**(2026-12-08 두 번째 요청: "헤더만 프로젝트
    색이다"). 머리말·꼬리말이 남색 띠로 위아래를 잡고, 그 사이 본문도 항목 제목 띠 · 표 ·
    인용 상자 · 사진 설명까지 모두 옅은 남색으로 깐다.

    **글이 놓이는 바탕만은 흰색으로 둔다** — 종이로 뽑을 때 남색을 깔면 잉크를 통째로 먹고
    글자도 흐려진다. 화면에서는 종이 둘레가 남색이라 사이트 안에 있는 것처럼 보인다.

    **print-color-adjust: exact 가 없으면 남색 띠가 인쇄에서 하얗게 빠진다**(브라우저가
    배경을 지우는 기본 동작). 띠와 강조 상자에만 걸어 둔다.
  */
  * { box-sizing: border-box; }
  /*
    바깥 바탕은 **사이트와 같은 남색**이고, 보고서는 그 위에 놓인 흰 종이다.
    위 여백이 넉넉한 것은 **단추 줄이 화면 위에 떠 있기 때문**이다 — 좁게 두었더니 단추가
    종이 위를 덮었다. 인쇄할 때는 단추가 사라지므로 아래 @media print 에서 되돌린다.
  */
  /*
    **바탕을 화면에 고정(background-attachment: fixed)하지 않는다.** 길어진 보고서에서
    고정 바탕은 화면 밖을 칠하지 않아 아래쪽이 회색으로 비었다(캡처로 확인). 아이폰 사파리도
    이 값을 제대로 그리지 않는다. 대신 html 에 같은 색을 깔아 끝까지 남색이 이어지게 한다.
  */
  html { background: #1b3159; }
  body {
    margin: 0; padding: 64px 18px 44px; color: #1e293b;
    background-color: #1b3159;
    background-image: linear-gradient(160deg, #182b4d 0%, #1b3159 55%, #203766 100%);
    background-repeat: no-repeat;
    font-family: "Malgun Gothic", "맑은 고딕", system-ui, -apple-system, sans-serif;
    font-size: 13px; line-height: 1.6; word-break: keep-all;
  }
  .sheet {
    max-width: 900px; margin: 0 auto; background: #fff; border-radius: 14px;
    overflow: hidden; box-shadow: 0 18px 50px rgba(8, 16, 32, 0.38);
  }
  .band {
    padding: 26px 30px 20px;
    background: linear-gradient(120deg, #0b1424 0%, #142440 55%, #1b3159 100%);
    color: #f8fafc;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .band-in { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
  .kicker { font-size: 10.5px; letter-spacing: 0.2em; color: #7cb0f5; margin-bottom: 7px; }
  h1 { font-size: 22px; margin: 0 0 5px; color: #fff; letter-spacing: -0.01em; }
  .meta { color: rgba(226, 232, 240, 0.74); font-size: 12.5px; }
  .stamp { text-align: right; color: rgba(226, 232, 240, 0.74); font-size: 11.5px;
           white-space: nowrap; line-height: 1.75; }
  .stamp b { color: #f8fafc; font-weight: 600; }
  .page { padding: 18px 30px 30px; }
  /* 항목 제목은 줄이 아니라 **옅은 남색 띠**다 — 본문에도 사이트 색이 남게 한다 */
  h2 { font-size: 12.5px; margin: 20px 0 9px; padding: 7px 11px; color: #1b3159;
       letter-spacing: 0.05em; background: #e9f0fb; border-left: 3px solid #2563eb;
       border-radius: 0 6px 6px 0;
       -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  /* 매물이 여럿일 때 매물마다 붙는 작은 머리(2026-12-17) */
  h3 { font-size: 11.5px; margin: 12px 0 6px; color: #1b3159; font-weight: 700; }
  h3 + table, table + h3 { margin-top: 6px; }
  table { width: 100%; border-collapse: collapse;
          border: 1px solid #dfe8f6; border-radius: 8px; overflow: hidden; }
  th, td { padding: 7px 10px; border-bottom: 1px solid #e6ecf7; text-align: left;
           vertical-align: top; }
  tr:last-child th, tr:last-child td { border-bottom: none; }
  th { width: 90px; color: #35507d; font-weight: 500; background: #f4f8fe;
       -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  tr.sum th, tr.sum td { background: #dbe7fa; border-bottom: none; color: #16294a;
                         font-weight: 600;
                         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .stars { font-size: 15px; letter-spacing: 1px; }
  .stars b { color: #f0a500; font-weight: 400; }
  .stars i { color: #ccd8ec; font-style: normal; }
  .avg { font-weight: 700; color: #1d4ed8; }
  /* 호가와 실거래를 견준 줄. 흰 종이라 화면 색(밝은 주황 · 청록)보다 한 단 진하게 */
  .ref { font-weight: 600; }
  .ref-high { color: #c2410c; }
  .ref-low { color: #0f766e; }
  .ref-same { color: #35507d; }
  .ref-none { color: #64748b; font-weight: 400; }
  .ref small { display: block; color: #64748b; font-weight: 400; font-size: 11px; }
  .quote { margin: 0; padding: 11px 13px; background: #f2f6fd; color: #243b61;
           border-left: 3px solid #2563eb; border-radius: 0 8px 8px 0;
           white-space: pre-wrap;
           -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .shots { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
  .shot { border: 1px solid #dde5f4; border-radius: 8px; overflow: hidden;
          break-inside: avoid; }
  .shot img { display: block; width: 100%; height: 150px; object-fit: cover; }
  .shot figcaption { padding: 6px 9px; font-size: 11.5px; color: #35507d;
                     background: #eef4fd; border-top: 1px solid #dfe8f6;
                     -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .empty { color: #9aa8c0; }
  /* 꼬리말도 남색 띠 — 머리말과 짝이 되어 종이 위아래를 잡는다 */
  footer { margin: 18px 0 0; padding: 12px 30px;
           background: linear-gradient(120deg, #142440 0%, #1b3159 100%);
           color: rgba(226, 232, 240, 0.78); font-size: 11px; display: flex;
           justify-content: space-between; gap: 12px;
           -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .bar { position: fixed; right: 16px; top: 14px; display: flex; gap: 8px; }
  .bar button { font: inherit; font-size: 12.5px; padding: 7px 15px; cursor: pointer;
                border-radius: 999px; border: 1px solid #cbd5e1; background: #fff;
                color: #334155; }
  .bar .go { background: linear-gradient(140deg, #2563eb 0%, #1d4ed8 100%);
             border-color: #1d4ed8; color: #fff; font-weight: 600;
             box-shadow: 0 4px 14px rgba(37, 99, 235, 0.3); }
  /* 좁은 화면(휴대폰)에서는 위아래로 세운다 — 머리말 오른쪽 날짜가 밀려 넘치기 때문 */
  @media (max-width: 560px) {
    body { padding: 60px 10px 24px; }
    .sheet { border-radius: 10px; }
    .band { padding: 20px 18px 16px; }
    .band-in { flex-direction: column; align-items: flex-start; gap: 10px; }
    .stamp { text-align: left; }
    .page { padding: 16px 18px 22px; }
    footer { padding: 11px 18px; flex-direction: column; gap: 4px; }
    .shots { grid-template-columns: 1fr; }
    .bar { right: 10px; top: 10px; }
  }
  /* 인쇄할 때는 단추를 빼고 여백을 종이에 맞춘다 */
  @media print {
    .bar { display: none; }
    /* 종이 둘레의 남색은 인쇄하지 않는다 — 종이가 곧 바탕이다 */
    html, body { background: #fff; }
    body { font-size: 11.5px; padding: 0; }
    .sheet { max-width: none; border-radius: 0; box-shadow: none; }
    /* 띠와 본문의 왼쪽 끝을 맞춘다 — 띠에만 안쪽 여백을 주면 제목이 본문보다 밀려 보인다 */
    .band { padding: 14px 16px 13px; }
    .page { padding: 14px 16px 10px; }
    footer { margin: 10px 0 0; padding: 9px 16px; }
    .shot img { height: 125px; }
    @page { margin: 13mm; }
  }
  /*
    여러 단지를 한 보고서에 담을 때(2026-12-08). 표지에 단지를 **나란히** 세우고,
    그 뒤에 단지마다 한 쪽씩 붙인다 — 화면의 비교 창이 그대로 종이로 나오는 꼴이다.
  */
  /*
    **좁은 화면에서는 표지 표를 옆으로 민다.** 종이는 폭이 정해져 있지만 폰은 아니라,
    단지 셋을 390px 에 욱여넣으면 **오른쪽 칸이 종이 밖으로 잘려 아예 보이지 않았다**
    (종이가 넘치는 것을 숨기기 때문. 실측). 인쇄할 때는 미는 상자를 풀어 통째로 찍는다.
  */
  .cmp-wrap { overflow-x: auto; }
  .cmp { width: 100%; border-collapse: collapse; border: 1px solid #dfe8f6;
         border-radius: 8px; overflow: hidden; }
  .cmp thead th, .cmp td { min-width: 104px; }
  .cmp tbody th { min-width: 72px; }
  .cmp th, .cmp td { padding: 7px 10px; border-bottom: 1px solid #e6ecf7;
                     text-align: left; vertical-align: top; }
  .cmp thead th { background: #dbe7fa; color: #16294a; font-weight: 600;
                  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cmp thead th span { display: block; font-weight: 400; font-size: 11px; color: #41619b; }
  .cmp tbody th { width: 86px; background: #f4f8fe; color: #35507d; font-weight: 500;
                  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .cmp tr:last-child th, .cmp tr:last-child td { border-bottom: none; }
  /* 단지마다 **새 쪽에서** 시작한다 — 두 단지가 한 쪽에 걸치면 어디까지가 누구 것인지 흐려진다 */
  .part { break-before: page; page-break-before: always; margin-top: 26px; }
  .part.first { break-before: auto; page-break-before: auto; margin-top: 0; }
  .who { margin: 0 0 12px; padding: 10px 13px; border-radius: 8px;
         background: linear-gradient(120deg, #142440 0%, #1b3159 100%); color: #fff;
         display: flex; align-items: baseline; justify-content: space-between; gap: 12px;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .who b { font-size: 15px; }
  .who span { font-size: 11.5px; color: rgba(226, 232, 240, 0.78); white-space: nowrap; }
  @media (max-width: 560px) {
    .who { flex-direction: column; gap: 3px; }
    .who span { white-space: normal; }
  }
  @media print {
    .cmp-wrap { overflow: visible; }
    .cmp thead th, .cmp td, .cmp tbody th { min-width: 0; }
  }
`;

/** HTML 에 그대로 넣을 수 없는 글자를 바꾼다. */
function esc(value) {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stars(score) {
  const n = Math.max(0, Math.min(5, Number(score) || 0));
  // 채운 별과 빈 별을 따로 감싼다 — 한 덩어리면 색을 하나만 줄 수 있어
  // 몇 개를 매겼는지가 한눈에 들어오지 않는다.
  return "<b>" + "★".repeat(n) + "</b><i>" + "☆".repeat(5 - n) + "</i>";
}

function today() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 첨부 하나를 글자(data URL)로 바꾼다. 실패하면 건너뛴다. */
function toDataUrl(aptSeq, fileId) {
  return fetchReviewFileBlob(aptSeq, fileId)
    .then(
      (blob) =>
        new Promise((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => resolve(null);
          reader.readAsDataURL(blob);
        })
    )
    .catch(() => null);
}

/**
 * 한 단지의 본문 — 점수 · 한 줄평 · 메모 · 사진.
 *
 * <p>한 단지짜리와 여러 단지짜리 보고서가 **같은 것을 쓴다**. 두 벌로 두면 항목을 더할 때
 * 한쪽만 고쳐진다.
 */
function blocks({ review, note, shots, videoCount, photoTotal, cap }) {
  const scored = REVIEW_ITEMS.filter((item) => Number(review && review[item.key]) > 0);
  const average = scored.length
    ? (scored.reduce((sum, item) => sum + Number(review[item.key]), 0) / scored.length).toFixed(1)
    : null;
  return `
  <h2>직접 보고 매긴 점수</h2>
  <table>
    ${
      scored.length
        ? REVIEW_ITEMS.map((item) => {
            const v = Number(review && review[item.key]) || 0;
            return `<tr><th>${esc(item.label)}</th><td>${
              v > 0
                ? `<span class="stars">${stars(v)}</span> ${v}점`
                : '<span class="empty">보지 않음</span>'
            }</td></tr>`;
          }).join("")
        : '<tr><td colspan="2" class="empty">아직 매긴 점수가 없습니다.</td></tr>'
    }
    ${average ? `<tr class="sum"><th>평균</th><td class="avg">${esc(average)}점 · ${scored.length}개 항목</td></tr>` : ""}
  </table>

  ${askingBlock(review)}

  <h2>한 줄평</h2>
  ${
    review && review.remark
      ? `<p class="quote">${esc(review.remark)}</p>`
      : '<p class="empty">적어 둔 한 줄평이 없습니다.</p>'
  }

  ${note ? `<h2>메모</h2><p class="quote">${esc(note)}</p>` : ""}

  <h2>사진${shots.length ? ` · ${shots.length}장` : ""}</h2>
  ${
    shots.length
      ? `<div class="shots">${shots
          .map(
            (shot) =>
              `<figure class="shot" style="margin:0"><img src="${shot.url}" alt="">` +
              (shot.caption ? `<figcaption>${esc(shot.caption)}</figcaption>` : "") +
              "</figure>"
          )
          .join("")}</div>`
      : '<p class="empty">붙여 둔 사진이 없습니다.</p>'
  }
  ${
    videoCount
      ? `<p class="empty" style="margin-top:8px">동영상 ${videoCount}개는 종이에 담을 수 없어 뺐습니다. 사이트에서 볼 수 있습니다.</p>`
      : ""
  }
  ${
    photoTotal > cap
      ? `<p class="empty" style="margin-top:8px">사진이 많아 ${cap}장까지만 담았습니다.</p>`
      : ""
  }`;
}

/**
 * 호가와 중개사(2026-12-16). <b>적은 것이 없으면 칸 자체를 넣지 않는다</b> — 종이에
 * 빈 표가 남으면 "못 들었다" 가 아니라 "기능이 고장 났다" 로 읽힌다.
 */
function askingBlock(review) {
  if (!review) return "";
  /*
    매물이 여러 개면 매물마다 표 하나다(2026-12-17). 머리에 "매물 1 · 101동 12층" 을 적어
    어느 집 값인지 종이에서도 가린다. 하나뿐이면 예전과 같은 모양이다.
  */
  const listings = listingsOf(review);
  if (!listings.length) return "";
  const multi = listings.length > 1;
  const tables = listings
    .map((one, index) => {
      const body = listingRows(one);
      if (!body) return "";
      const place = listingPlace(one);
      const head = multi ? `<h3>매물 ${index + 1}${place ? ` · ${esc(place)}` : ""}</h3>` : "";
      const placeRow = !multi && place ? `<tr><th>동 · 층</th><td>${esc(place)}</td></tr>` : "";
      return `${head}<table>${placeRow}${body}</table>`;
    })
    .filter(Boolean);
  if (!tables.length) return "";
  return `
  <h2>${multi ? "본 매물 · 호가" : "호가 · 중개사"}</h2>
  ${tables.join("")}`;
}

/** 매물 한 개의 줄들. 적은 것이 없으면 빈 글자. */
function listingRows(review) {
  const price = Number(review.asking_price) || 0;
  const pyeong = Number(review.asking_pyeong) || 0;
  const rows = [];
  if (price > 0) {
    rows.push(
      `<tr><th>호가</th><td class="avg">${esc(formatManwon(price))}${
        pyeong ? ` · ${pyeong}평` : ""
      }</td></tr>`
    );
  }
  /*
    호가를 최근 실거래와 견준 줄(2026-12-16). 종이로 받는 사람도 "비싼가" 를 바로 본다.
    계산은 서버가 하고 화면과 같은 글을 쓴다(`askingRef`).
  */
  const ref = price > 0 ? askingRef(review) : null;
  if (ref) {
    rows.push(
      `<tr><th>실거래와 비교</th><td class="ref ref-${ref.tone}">${esc(ref.text)}${
        ref.detail ? `<small>${esc(ref.detail)}</small>` : ""
      }</td></tr>`
    );
  }
  if (review.agent_nm) rows.push(`<tr><th>중개사무소</th><td>${esc(review.agent_nm)}</td></tr>`);
  if (review.agent_tel) rows.push(`<tr><th>연락처</th><td>${esc(review.agent_tel)}</td></tr>`);
  if (review.agent_memo) rows.push(`<tr><th>들은 말</th><td>${esc(review.agent_memo)}</td></tr>`);
  return rows.join("");
}

/** 첨부 목록에서 사진을 글자로 바꿔 담는다. 동영상은 개수만 센다. */
async function loadShots(aptSeq, files, cap) {
  const photos = (files || []).filter((f) => f.kind === "PHOTO");
  const shots = [];
  for (const file of photos.slice(0, cap)) {
    const url = await toDataUrl(aptSeq, file.file_id);
    if (url) shots.push({ url, caption: file.caption || "" });
  }
  return {
    shots,
    videoCount: (files || []).filter((f) => f.kind === "VIDEO").length,
    photoTotal: photos.length,
  };
}

/** 머리말에 적을 "강남구 대치동 316 · 1979년 준공". */
function metaOf(complex) {
  const address = [complex.sggNm, complex.umdNm, complex.jibun].filter(Boolean).join(" ");
  return [address, complex.buildYear ? `${complex.buildYear}년 준공` : ""]
    .filter(Boolean)
    .join(" · ");
}

/** 창을 먼저 열고 "만드는 중" 을 띄운다. 막혔으면 null. */
function openBlank(title) {
  const win = window.open("", "_blank");
  if (!win) return null;
  win.document.write(
    '<!doctype html><meta charset="utf-8"><title>' + title + '</title>' +
      '<body style="margin:0;padding:2.4rem 1.8rem;color:#f8fafc;' +
      'font-family:system-ui,sans-serif;' +
      'background:linear-gradient(160deg,#182b4d 0%,#1b3159 55%,#203766 100%)">' +
      '<div style="font-size:.8rem;letter-spacing:.2em;color:#7cb0f5">' + title + '</div>' +
      '<div style="margin-top:.6rem;font-size:1.05rem">보고서를 만드는 중…</div></body>'
  );
  win.document.close();
  return win;
}

/** 새 창 보고서의 단추 줄. 공유 페이지는 창을 닫을 일이 없어 인쇄만 둔다. */
const BAR_POPUP =
  '<button type="button" class="go" onclick="window.print()">인쇄 · PDF 저장</button>' +
  '<button type="button" onclick="window.close()">닫기</button>';
const BAR_SHARED =
  '<button type="button" class="go" onclick="window.print()">인쇄 · PDF 저장</button>';

/**
 * 보고서 한 장의 틀(머리말 띠 · 본문 · 꼬리말). 새 창 보고서 둘과 공유 페이지가 함께 쓴다
 * (2026-12-30) — 세 벌로 두면 색과 여백이 갈린다.
 */
function pageHtml({ docTitle, kicker, h1, meta, stamp, main, footLeft, footRight, bar }) {
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(docTitle)}</title>
<style>
${STYLES}</style></head>
<body>
  <div class="bar">${bar}</div>

  <div class="sheet">
  <header class="band">
    <div class="band-in">
      <div>
        <div class="kicker">${esc(kicker)}</div>
        <h1>${esc(h1)}</h1>
        <div class="meta">${esc(meta)}</div>
      </div>
      <div class="stamp">${stamp}</div>
    </div>
  </header>

  <main class="page">
  ${main}
  </main>

  <footer>
    <span>${esc(footLeft)}</span>
    <span>${esc(footRight)}</span>
  </footer>
  </div>
</body></html>`;
}

function stampHtml(visited, madeLabel, madeDate) {
  return `다녀온 날 <b>${esc(visited || "-")}</b><br>${esc(madeLabel)} <b>${esc(madeDate || "-")}</b>`;
}

/** 한 단지짜리 본문. */
function singleMain({ review, note, shots, videoCount, photoTotal }) {
  return blocks({ review, note, shots, videoCount, photoTotal, cap: MAX_PHOTOS });
}

/**
 * 보고서를 새 창에 그리고 인쇄 창을 띄운다.
 *
 * @returns {Promise<string>} 빈 문자열이면 성공, 아니면 사용자에게 보여 줄 까닭
 */
export async function openVisitReport({ aptSeq, complex, review, files, note }) {
  /*
    **창을 먼저 연다.** 사진을 받은 뒤에 열면 브라우저가 "사용자가 누른 것" 으로 보지 않아
    팝업 차단에 걸립니다(받는 데 몇 백 ms 가 걸리기 때문).
  */
  const win = openBlank("임장 보고서");
  if (!win) {
    return "팝업이 막혀 있습니다. 이 사이트의 팝업을 허용해 주세요.";
  }

  const { shots, videoCount, photoTotal } = await loadShots(aptSeq, files, MAX_PHOTOS);
  if (win.closed) return "";

  const html = pageHtml({
    docTitle: `임장 보고서 · ${complex.aptNm || aptSeq}`,
    kicker: "SJ 임장 노트 · 임장 보고서",
    h1: complex.aptNm || aptSeq,
    meta: metaOf(complex) || "주소 정보 없음",
    stamp: stampHtml(review && review.visit_date, "작성한 날", today()),
    main: singleMain({ review, note, shots, videoCount, photoTotal }),
    footLeft: "SJ 임장 노트에서 뽑았습니다",
    footRight: aptSeq,
    bar: BAR_POPUP,
  });

  win.document.open();
  win.document.write(html);
  win.document.close();
  return "";
}

/**
 * 여러 단지짜리 본문 — 표지(나란히 비교) + 단지마다 한 쪽.
 *
 * @param parts `[{entry:{aptSeq, complex, note}, review, shots, videoCount, photoTotal}]`
 */
function bundleMain(parts) {
  const avgOf = (review) => {
    const scored = REVIEW_ITEMS.filter((item) => Number(review && review[item.key]) > 0);
    if (scored.length === 0) return null;
    return scored.reduce((sum, item) => sum + Number(review[item.key]), 0) / scored.length;
  };
  const averages = parts.map((part) => avgOf(part.review));
  // 가장 높은 평균을 표시한다 — 한 곳만 매겼으면 견줄 것이 없어 표시하지 않는다(비교 창과 같은 규칙)
  const valid = averages.filter((v) => v != null);
  const bestAvg = valid.length >= 2 ? Math.max(...valid) : null;

  /** 표지의 한 줄. 아무도 매기지 않은 항목은 줄을 그리지 않는다. */
  const row = (label, render) =>
    `<tr><th>${esc(label)}</th>${parts
      .map((part, i) => `<td>${render(part, i)}</td>`)
      .join("")}</tr>`;

  // 한 곳뿐이면 표지를 그리지 않는다 — 칸이 하나인 비교 표는 견줄 것이 없다
  const cover = parts.length < 2 ? "" : `
  <h2>한눈에 비교</h2>
  <div class="cmp-wrap">
  <table class="cmp">
    <thead><tr><th>항목</th>${parts
      .map(
        (part) =>
          `<th>${esc(part.entry.complex.aptNm || part.entry.aptSeq)}` +
          (part.entry.complex.umdNm ? `<span>${esc(part.entry.complex.umdNm)}</span>` : "") +
          "</th>"
      )
      .join("")}</tr></thead>
    <tbody>
      ${row("평균", (part, i) =>
        averages[i] == null
          ? '<span class="empty">-</span>'
          : `<span class="avg">${averages[i].toFixed(1)}점</span>` +
            (bestAvg != null && averages[i] === bestAvg ? " 👍" : "")
      )}
      ${REVIEW_ITEMS.filter((item) =>
        parts.some((part) => Number(part.review && part.review[item.key]) > 0)
      )
        .map((item) =>
          row(item.label, (part) => {
            const v = Number(part.review && part.review[item.key]) || 0;
            return v > 0
              ? `<span class="stars">${stars(v)}</span>`
              : '<span class="empty">-</span>';
          })
        )
        .join("")}
      ${row("다녀온 날", (part) =>
        part.review && part.review.visit_date
          ? esc(part.review.visit_date)
          : '<span class="empty">-</span>'
      )}
      ${row("한 줄평", (part) =>
        part.review && part.review.remark
          ? esc(part.review.remark)
          : '<span class="empty">-</span>'
      )}
    </tbody>
  </table>
  </div>
  <p class="empty" style="margin-top:8px">👍 는 그 줄에서 평균이 가장 높은 단지입니다.</p>`;

  const sections = parts
    .map(
      (part, i) => `
  <section class="part${i === 0 ? " first" : ""}">
    <div class="who">
      <b>${esc(part.entry.complex.aptNm || part.entry.aptSeq)}</b>
      <span>${esc(metaOf(part.entry.complex) || "주소 정보 없음")}</span>
    </div>
    ${
      part.review || part.shots.length
        ? blocks({
            review: part.review,
            note: part.entry.note,
            shots: part.shots,
            videoCount: part.videoCount,
            photoTotal: part.photoTotal,
            cap: MAX_PHOTOS_BUNDLE,
          })
        : '<p class="empty">아직 남긴 임장 기록이 없습니다.</p>' +
          (part.entry.note ? `<h2>메모</h2><p class="quote">${esc(part.entry.note)}</p>` : "")
    }
  </section>`
    )
    .join("");

  return cover + sections;
}

/** 묶음의 다녀온 날 — 하루면 그날, 여러 날이면 "첫날 ~ 끝날". */
function visitSpan(parts) {
  const visited = parts
    .map((part) => part.review && part.review.visit_date)
    .filter(Boolean)
    .sort();
  if (visited.length === 0) return "-";
  return visited[0] === visited[visited.length - 1]
    ? visited[0]
    : `${visited[0]} ~ ${visited[visited.length - 1]}`;
}

/**
 * 여러 단지를 **한 보고서**로 뽑는다(2026-12-08 사용자 요청).
 *
 * <p>발품은 하루에 서너 곳을 돌지만 보고서는 한 단지만 나왔다 — "오늘 본 곳" 을 한 장으로
 * 묶지 못하면 결국 사람이 여러 장을 들고 견줘야 한다.
 *
 * <p><b>새 API 를 만들지 않았다.</b> 단지마다 이미 있는 임장 기록 조회
 * (`GET /member/reviews/{aptSeq}`)를 부르면 점수와 첨부 목록이 함께 온다.
 *
 * <p><b>표지에 단지를 나란히 세운다.</b> 화면의 비교 창과 같은 모양이라, 쪽을 넘기지 않고도
 * 어디가 나았는지 먼저 보인다. 그 뒤에 단지마다 한 쪽씩 붙는다.
 *
 * <p><b>사진은 단지당 4장까지다.</b> 한 단지짜리(8장)보다 적다 — 네 단지면 사진만 32장이라
 * 받는 데도 오래 걸리고 글자로 바꾼 보고서가 수십 MB 가 된다.
 *
 * @returns {Promise<string>} 빈 문자열이면 성공, 아니면 사용자에게 보여 줄 까닭
 */
export async function openVisitReportBundle({ entries }) {
  const list = (entries || []).filter((entry) => entry && entry.aptSeq);
  if (list.length === 0) return "담을 단지가 없습니다.";

  const win = openBlank("임장 보고서");
  if (!win) return "팝업이 막혀 있습니다. 이 사이트의 팝업을 허용해 주세요.";

  const parts = [];
  for (const entry of list) {
    /*
      **한 단지를 못 받아도 나머지는 담는다.** 보고서가 통째로 날아가는 것보다
      "이 단지는 기록을 불러오지 못했습니다" 가 낫다.
    */
    let data = null;
    try {
      data = await fetchReview(entry.aptSeq);
    } catch (e) {
      data = null;
    }
    const review = data && data.saved ? data : null;
    const media = await loadShots(entry.aptSeq, (data && data.files) || [], MAX_PHOTOS_BUNDLE);
    parts.push({ entry, review, ...media });
    if (win.closed) return "";
  }

  const html = pageHtml({
    docTitle: `임장 보고서 · ${parts.length}개 단지`,
    kicker: "SJ 임장 노트 · 임장 보고서",
    h1: `${parts.length}개 단지`,
    meta: parts.map((part) => part.entry.complex.aptNm || part.entry.aptSeq).join(" · "),
    stamp: stampHtml(visitSpan(parts), "작성한 날", today()),
    main: bundleMain(parts),
    footLeft: "SJ 임장 노트에서 뽑았습니다",
    footRight: `${parts.length}개 단지`,
    bar: BAR_POPUP,
  });

  if (win.closed) return "";
  win.document.open();
  win.document.write(html);
  win.document.close();
  return "";
}

/**
 * **링크로 받은 사람이 보는 보고서**(2026-12-30, `share.js`).
 *
 * <p>새 창 보고서와 **같은 틀 · 같은 본문**이다. 다른 점은 둘이다.
 * <ul>
 *   <li>사진을 글자로 바꾸지 않고 **주소로 건다** — 링크 값만으로 받을 수 있는 사진 주소
 *       (`/estate/share/{token}/files/...`)를 서버가 열어 둔다. 받는 사람에게는 출입증이 없다.</li>
 *   <li>단추는 인쇄 하나다. 머리말의 날은 "공유한 날" 이다.</li>
 * </ul>
 *
 * @param data   `GET /estate/share/{token}` 응답 `{title, shared_at, parts:[{complex, review, photos, video_count, note}]}`
 * @param photoUrl `(aptSeq, fileId) => 주소`
 */
export function sharedReportHtml(data, photoUrl) {
  const parts = ((data && data.parts) || []).map((part) => {
    const c = part.complex || {};
    const photos = part.photos || [];
    const cap = (data.parts || []).length > 1 ? MAX_PHOTOS_BUNDLE : MAX_PHOTOS;
    return {
      entry: {
        aptSeq: c.apt_seq,
        complex: {
          aptNm: c.apt_nm,
          sggNm: c.sgg_nm,
          umdNm: c.umd_nm,
          jibun: c.jibun,
          buildYear: c.build_year,
        },
        note: part.note || "",
      },
      review: part.review || null,
      shots: photos
        .slice(0, cap)
        .map((photo) => ({ url: esc(photoUrl(c.apt_seq, photo.file_id)), caption: photo.caption || "" })),
      videoCount: Number(part.video_count) || 0,
      photoTotal: photos.length,
    };
  });
  const title = (data && data.title) || "";
  const kicker = title ? `SJ 임장 노트 · ${title}` : "SJ 임장 노트 · 함께 보는 임장 보고서";
  const sharedAt = (data && data.shared_at) || "";
  if (parts.length === 1) {
    const part = parts[0];
    const complex = part.entry.complex;
    return pageHtml({
      docTitle: `임장 보고서 · ${complex.aptNm || part.entry.aptSeq}`,
      kicker,
      h1: complex.aptNm || part.entry.aptSeq,
      meta: metaOf(complex) || "주소 정보 없음",
      stamp: stampHtml(part.review && part.review.visit_date, "공유한 날", sharedAt),
      main: part.review || part.shots.length
        ? singleMain({
            review: part.review,
            note: part.entry.note,
            shots: part.shots,
            videoCount: part.videoCount,
            photoTotal: part.photoTotal,
          })
        : '<p class="empty">아직 남긴 임장 기록이 없습니다.</p>' +
          (part.entry.note ? `<h2>메모</h2><p class="quote">${esc(part.entry.note)}</p>` : ""),
      footLeft: "SJ 임장 노트에서 공유한 보고서입니다",
      footRight: "sj-lab.co.kr",
      bar: BAR_SHARED,
    });
  }
  return pageHtml({
    docTitle: `임장 보고서 · ${parts.length}개 단지`,
    kicker,
    h1: `${parts.length}개 단지`,
    meta: parts.map((part) => part.entry.complex.aptNm || part.entry.aptSeq).join(" · "),
    stamp: stampHtml(visitSpan(parts), "공유한 날", sharedAt),
    main: bundleMain(parts),
    footLeft: "SJ 임장 노트에서 공유한 보고서입니다",
    footRight: "sj-lab.co.kr",
    bar: BAR_SHARED,
  });
}

export default openVisitReport;
