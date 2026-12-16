import { formatManwon } from "./api";
import { colors } from "./theme";

/*
  글자색. **비싼 쪽을 빨강으로 두지 않는다** — 호가가 실거래보다 높은 것은 흔한 일이고
  "잘못됐다" 가 아니다. 주황(주의) · 청록(싼 편) · 옅은 글자(비슷 · 견줄 수 없음)다.
*/
export const ASKING_TONE_COLOR = {
  high: colors.areaText,
  low: colors.teal,
  same: colors.textSoft,
  none: colors.textFaint,
};

/**
 * 호가를 같은 평형의 최근 실거래와 견준 한 줄(2026-12-16).
 *
 * **계산은 서버가 한다**(`asking_ref_*` · `asking_gap_pct`). 여기서는 글로만 바꾼다 —
 * 카드 · 비교 창 · 보고서 · 기록 창 네 곳이 같은 식을 따로 쓰면 언젠가 어긋난다.
 *
 * 돌려주는 값: `{ tone, text, detail }` 또는 `null`(호가가 없거나 서버가 견주지 않았을 때).
 * - `tone`: `high`(실거래보다 비쌈) · `low`(쌈) · `same`(±0.5% 안) · `none`(견줄 수 없음)
 * - `text`: 한 줄 요약 · `detail`: 무엇과 견줬는지(기간 · 평형 · 해제 거래 제외)
 */
export function askingRef(review) {
  if (!review || !Number(review.asking_price)) return null;
  // 옛 서버는 이 칸을 주지 않는다 — 그때는 아무것도 그리지 않는다(틀린 말보다 낫다)
  if (review.asking_ref_count === undefined) return null;
  const months = Number(review.asking_ref_months) || 12;
  const pyeong = Number(review.asking_pyeong) || 0;
  /*
    **평형이 없으면 견주지 않는다.** 한 단지에 24평 · 34평이 있어 섞으면 틀린 숫자가 된다.
    막지는 않고 무엇을 하면 견줄 수 있는지 알린다.
  */
  if (!pyeong) {
    return { tone: "none", text: "평형을 적으면 최근 실거래와 견줍니다", detail: "" };
  }
  const count = Number(review.asking_ref_count) || 0;
  if (count === 0 || review.asking_gap_pct == null) {
    return {
      tone: "none",
      text: `최근 ${months}개월 ${pyeong}평 실거래 없음`,
      detail: "단지 상세의 거래 내역에서 더 오래된 거래를 볼 수 있습니다",
    };
  }
  const gap = Number(review.asking_gap_pct);
  const avg = formatManwon(Number(review.asking_ref_avg));
  const head = `최근 실거래 ${count}건 평균 ${avg}`;
  let tone = "same";
  let text = `${head}과 비슷`;
  if (gap >= 0.5) {
    tone = "high";
    text = `${head}보다 ${gap.toFixed(1)}% 높음`;
  } else if (gap <= -0.5) {
    tone = "low";
    text = `${head}보다 ${Math.abs(gap).toFixed(1)}% 낮음`;
  }
  const range =
    review.asking_ref_from && review.asking_ref_from !== review.asking_ref_to
      ? `${shortDate(review.asking_ref_from)} ~ ${shortDate(review.asking_ref_to)}`
      : shortDate(review.asking_ref_to);
  return { tone, text, detail: `${range} · ${pyeong}평 · 해제된 거래 제외` };
}

/** "2026-11-06" → "26.11.06" (좁은 칸에 들어가게) */
function shortDate(value) {
  if (!value) return "";
  const [y, m, d] = String(value).split("-");
  return `${y.slice(2)}.${m}.${d}`;
}
