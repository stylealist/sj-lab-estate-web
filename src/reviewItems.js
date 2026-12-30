/*
  임장 점수 항목. 기록 창(`VisitReview`) · 비교 창 · 마이페이지 · 보고서가 함께 쓴다.

  **React 없는 파일에 둔다**(2026-12-30). 링크로 여는 공유 보고서(`share.js`)도 보고서 그리기
  코드를 쓰는데, 이 목록이 `VisitReview.js` 안에 있으면 그 화면 전체(React · 달력 · 사진 창)가
  공유 페이지 번들에 함께 딸려 간다.

  **주차는 나중에 더한 항목이다**(2026-12-02). 컬럼이 아직 없는 DB 에서는 서버가 빼고
  돌려주므로, 화면도 `extraReady` 일 때만 입력칸을 그린다. 보여 주는 쪽(비교 창·마이페이지)은
  값이 있는 기록에만 줄을 그려 자연히 숨겨진다.
*/
export const REVIEW_ITEMS = [
  { key: "score_traffic", label: "교통" },
  { key: "score_school", label: "학군" },
  { key: "score_quiet", label: "소음" },
  { key: "score_manage", label: "관리" },
  { key: "score_parking", label: "주차", extra: true },
];
