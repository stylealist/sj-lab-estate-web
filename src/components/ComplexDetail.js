import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { colors } from "../theme";
import {
  fetchComplexDetail,
  fetchComplexMonthly,
  fetchComplexNearby,
  fetchComplexRentMonthly,
  fetchComplexRentTrades,
  fetchComplexTrades,
  formatArea,
  formatCount,
  formatManwon,
  formatManwonShort,
  fetchReview,
  formatYm,
  formatYmLong,
  isLoggedIn,
} from "../api";
import TrendChart from "./TrendChart";
import FavoriteBar from "./FavoriteBar";
import VisitReview, { REVIEW_ITEMS, Stars } from "./VisitReview";
import { VisitPlanButton } from "./VisitPlans";

/**
 * 거래 내역을 한 번에 받아 오는 건수(2026-11-11).
 *
 * <p>종전에는 12건만 받아 <b>"최근 거래"</b> 였다. 사용자가 "거래 내역이 쭉 나오면 좋겠다"고
 * 해서 서버 상한(500)까지 받아 두고, 높이를 제한한 상자 안에서 스크롤로 본다. 500 을 넘는
 * 단지는 화면이 "더 있습니다"를 적는다 — 조용히 자르면 "기록이 여기까지"로 읽힌다.
 */
const TRADE_LIMIT = 500;

/**
 * 월세를 전세로 환산할 때 쓰는 **전월세전환율**(연).
 *
 * <p>월세 거래는 보증금만 보면 전세보다 훨씬 싸 보여 **나란히 둘 수 없다.** 그래서
 * `보증금 + 월세 × 12 ÷ 전환율` 로 "전세라면 얼마쯤"을 함께 적는다.
 *
 * <p><b>이 값은 가정이다.</b> 실제 전환율은 지역·시기마다 다르고(최근 수도권 아파트는 4~5%대)
 * 원천 데이터에는 없다. 그래서 화면에 <b>"연 5% 기준"이라고 밝혀 적는다</b> — 평형을 전용률
 * 0.75 로 환산하면서 전용 ㎡를 함께 적어 두는 것과 같은 규칙이다. 숨기고 쓰면 사람들이
 * 원천 숫자로 오해한다.
 */
const RENT_TO_JEONSE_RATE = 0.05;

/** 월세를 전세로 환산한 금액(만원). 전세 거래(월세 0)는 보증금 그대로다. */
function toJeonseEquivalent(deposit, monthlyRent) {
  const base = Number(deposit) || 0;
  const monthly = Number(monthlyRent) || 0;
  if (monthly <= 0) return base;
  return base + (monthly * 12) / RENT_TO_JEONSE_RATE;
}

/**
 * 단지 상세 — 고른 아파트의 매매·전월세를 월 단위로 보여 준다.
 *
 * <p><b>지도 왼쪽 패널(`MapSidePanel`) 안을 가득 채운다</b>(2026-10-21). 2026-10-15 ~ 10-21 에는
 * 지도 위 떠 있는 팝업(`ComplexPopup`, `sj-lab/trash/2026-10-21/` 로 옮김)이었는데, 창이 작아
 * 월별 표와 차트를 한눈에 볼 수 없었다. 패널은 **화면 높이를 전부 쓰므로** 평형 → 추세 → 월별 표
 * → 최근 거래가 스크롤 한 번에 들어온다. 팝업에 있던 끌어 옮기기·말풍선 꼬리는 패널에서는
 * 필요가 없어졌다(자리가 고정이고 지도를 가리지 않는다).
 *
 * <p><b>매매와 전월세를 같은 달 기준으로 나란히 둔다.</b> 두 표(`apt_trade`·`apt_rent`)가
 * 따로라 서버도 두 번 부르지만, 탭을 누를 때마다 다시 부르면 비교가 끊긴다 — 그래서 한 번에
 * 둘 다 받아 두고 탭은 화면에서만 바꾼다.
 *
 * <p><b>평형은 분양 평형이다</b>(2026-10-28 바뀜). 원천에 전용면적만 있어 통상 전용률 0.75 로
 * 되짚어 환산한다 — 추정이므로 버튼과 안내문에 전용 ㎡를 함께 적는다.
 *
 * @param areaM2 그 단지가 차지하는 넓이(㎡). 지도가 테두리를 받을 때 함께 알려 준다.
 * @param onClose 닫기 — 패널이 지역 보기(단지 목록)로 돌아간다.
 */
function ComplexDetail({
  propertyType,
  aptSeq,
  umdNm,
  aptNm,
  fromYm,
  toYm,
  areaM2,
  onClose,
  memberReady,
  targetReady,
  reviewReady,
  reviewFileReady,
  reviewExtraReady,
  reviewAskingReady,
  planReady,
  onMemberChanged,
}) {
  const [detail, setDetail] = useState(null);
  /*
    메모·임장·목표가를 남기면 **서버가 관심에도 담는다**(2026-12-01). 임장 창은 관심 단추와
    형제라 서로의 상태를 모르므로, 무언가 저장되면 이 값을 올려 **관심 단추가 다시 읽게** 한다.
  */
  const [memberBump, setMemberBump] = useState(0);
  const handleMemberChanged = useCallback(() => {
    setMemberBump((prev) => prev + 1);
    if (onMemberChanged) onMemberChanged();
  }, [onMemberChanged]);

  /*
    **내 임장 기록을 상세 맨 위에 적는다**(2026-12-15 사용자 요청). 종전에는 제목 줄의 📋 를
    눌러 창을 열어야만 내가 매긴 점수가 보였다 — 가 본 곳인지조차 한눈에 알 수 없었다.

    - **기록이 없으면 "아직 안 가 봤습니다" 를 적는다.** 칸을 통째로 숨기면 그런 기능이
      있는 줄 모르고 지나간다(관심·목표가 단추와 같은 판단).
    - 표가 없거나(`reviewReady === false`) 로그인하지 않았으면 **그리지 않는다** — 눌러도
      아무 일이 없는 자리를 두지 않는다.
    - 저장하면 `memberBump` 가 올라 **다시 읽는다.** 창에서 점수를 고치고 닫으면 이 칸도
      따라 바뀌어야 한다.
  */
  const [myReview, setMyReview] = useState(null);
  const [reviewOpenSignal, setReviewOpenSignal] = useState(0);
  /* 실제로 매긴 항목만 — 안 매긴 것은 null 이라 "주차 -" 가 줄에 남지 않는다 */
  const scoredItems = useMemo(
    () =>
      myReview
        ? REVIEW_ITEMS.filter((item) => (!item.extra || reviewExtraReady) && myReview[item.key])
        : [],
    [myReview, reviewExtraReady],
  );
  const canReview = reviewReady && isLoggedIn();
  useEffect(() => {
    if (!canReview || !aptSeq) {
      setMyReview(null);
      return;
    }
    let alive = true;
    fetchReview(aptSeq)
      .then((data) => {
        /*
          **`saved` 로 판단한다**(2026-12-15 사용자 지적: "왜 임장기록을 기록하지않은곳도
          임장 기록 수정하기로 나오는거야?"). 이 API 는 기록이 없어도 404 가 아니라
          `{apt_seq, saved: false, files: []}` 를 돌려준다 — `apt_seq` 가 있는지로 보면
          **가 본 적 없는 단지도 기록이 있는 것으로** 읽힌다. 임장 창(`VisitReview`)도
          같은 값을 본다.
        */
        if (alive) setMyReview(data && data.saved ? data : null);
      })
      /* 이 칸이 없다고 상세가 멈추면 안 된다 — 조용히 비운다(주변 환경과 같은 규칙) */
      .catch(() => {
        if (alive) setMyReview(null);
      });
    return () => {
      alive = false;
    };
  }, [canReview, aptSeq, memberBump]);

  const [pyeong, setPyeong] = useState(null);
  const [mode, setMode] = useState("trade"); // trade | rent
  // 기간을 화면에서 고른 범위로 볼지, 전체 기록으로 볼지
  const [wholePeriod, setWholePeriod] = useState(false);
  const [tradeMonthly, setTradeMonthly] = useState([]);
  const [rentMonthly, setRentMonthly] = useState([]);
  const [trades, setTrades] = useState([]);
  const [rentTrades, setRentTrades] = useState([]);
  const [loading, setLoading] = useState(false);
  // 첫 묶음(단지 기본 + 월별 + 최근 거래)이 다 들어왔는지. 그 전에는 내용 대신 자리맞춤을 보여 준다.
  const [firstLoaded, setFirstLoaded] = useState(false);
  const [error, setError] = useState("");
  /*
    **주변 환경**(2026-12-09) — 가장 가까운 학교·버스정류장·편의시설의 이름과 거리.
    단지 기본 정보와 **따로 받는다**: 이 값이 늦어도 가격·추세는 먼저 보여야 하고,
    표나 권한이 없으면 이 칸만 빠지면 된다.
  */
  const [nearby, setNearby] = useState(null);

  // 단지 기본 정보 + 평형 목록
  useEffect(() => {
    let alive = true;
    setDetail(null);
    setPyeong(null);
    setError("");
    fetchComplexDetail(propertyType, aptSeq, umdNm)
      .then((data) => {
        if (!alive) return;
        setDetail(data);
        // 거래가 가장 많은 평형을 먼저 보여 준다(그 단지의 대표 평형).
        // **매매가 없는 단지**(전국 3,053개)는 평형 건수가 전월세 건수로 온다 — 둘 중 있는 쪽으로 센다.
        const areas = data.areas || [];
        const weight = (a) => Number(a.deal_count) || Number(a.rent_count) || 0;
        const main = areas.slice().sort((a, b) => weight(b) - weight(a))[0];
        setPyeong(main ? main.pyeong : null);
        // 매매 기록이 없으면 전월세 탭을 먼저 펴 준다 — 매매 탭이 열리면 빈 화면만 보인다
        if (data.trade_available === false) setMode("rent");
      })
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [propertyType, aptSeq, umdNm]);

  // 주변 환경(기간·평형과 무관하므로 단지가 바뀔 때만 받는다)
  useEffect(() => {
    let alive = true;
    setNearby(null);
    fetchComplexNearby(propertyType, aptSeq)
      .then((data) => alive && setNearby(data))
      // 주변 정보는 덤이다 — 못 받아도 화면에 오류를 띄우지 않고 그 칸만 빠진다.
      .catch(() => alive && setNearby({ ready: false }));
    return () => {
      alive = false;
    };
  }, [propertyType, aptSeq]);

  // 월별 매매 + 월별 전월세 + 최근 거래를 한 번에 받는다(탭은 화면에서만 바꾼다)
  useEffect(() => {
    if (!detail) return;
    let alive = true;
    setLoading(true);
    const period = wholePeriod ? {} : { fromYm, toYm };
    const params = { umdNm, pyeong, ...period };
    Promise.all([
      fetchComplexMonthly(propertyType, aptSeq, params).then((d) => alive && setTradeMonthly(d.items || [])),
      fetchComplexRentMonthly(propertyType, aptSeq, params).then((d) => alive && setRentMonthly(d.items || [])),
      fetchComplexTrades(propertyType, aptSeq, { umdNm, pyeong, limit: TRADE_LIMIT }).then(
        (d) => alive && setTrades(d.items || [])
      ),
      fetchComplexRentTrades(propertyType, aptSeq, { umdNm, pyeong, limit: TRADE_LIMIT }).then(
        (d) => alive && setRentTrades(d.items || [])
      ),
    ])
      .catch((e) => alive && setError(e.message))
      .finally(() => {
        if (!alive) return;
        setLoading(false);
        setFirstLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [detail, propertyType, aptSeq, umdNm, pyeong, fromYm, toYm, wholePeriod]);

  const areas = (detail && detail.areas) || [];
  // 매매 기록이 없는 단지인가(서버가 `trade_available: false` 로 알려 준다)
  const tradeMissing = Boolean(detail) && detail.trade_available === false;
  const currentArea = useMemo(() => areas.find((a) => a.pyeong === pyeong) || null, [areas, pyeong]);

  const monthly = mode === "trade" ? tradeMonthly : rentMonthly;
  // 표는 최근 달이 위로 — 지도에서 핀을 누르는 사람은 "지금 얼마인가"를 먼저 본다
  const rows = useMemo(() => monthly.slice().reverse(), [monthly]);
  // 거래 내역도 탭을 따라 바뀐다(매매 ↔ 전월세). 서버가 최근 계약일 먼저로 정렬해 준다.
  const dealRows = mode === "trade" ? trades : rentTrades;
  const latest = monthly.length > 0 ? monthly[monthly.length - 1] : null;

  /**
   * **전세가율** — 전세 보증금이 매매가의 몇 %인가(= 갭 투자에 얼마가 드는가).
   *
   * <p>두 표(매매·전월세)를 **이미 받아 두고도 엮어 쓰지 않고** 있었다. 같은 평형·같은 기간의
   * 두 평균을 나누기만 하면 "얼마를 들고 들어가야 하나"가 바로 보인다.
   *
   * <p>평균은 **건수로 가중**한다(달마다 거래 수가 달라 단순 평균은 한 건짜리 달에 끌려간다).
   * 전세가 없고 월세만 있는 단지는 <b>월세를 환산해</b> 쓰고 그 사실을 화면에 적는다.
   */
  const gapInfo = useMemo(() => {
    const weighted = (items, countKey, valueKey) => {
      let sum = 0;
      let count = 0;
      items.forEach((row) => {
        const n = Number(row[countKey]) || 0;
        const value = Number(row[valueKey]) || 0;
        if (n > 0 && value > 0) {
          sum += value * n;
          count += n;
        }
      });
      return count > 0 ? { value: sum / count, count } : null;
    };

    const trade = weighted(tradeMonthly, "deal_count", "avg_amount");
    if (!trade) return null;

    const jeonse = weighted(rentMonthly, "jeonse_count", "avg_jeonse_deposit");
    if (jeonse) {
      return {
        trade: trade.value,
        rent: jeonse.value,
        rentCount: jeonse.count,
        tradeCount: trade.count,
        converted: false,
      };
    }
    // 전세가 없으면 월세를 환산해 본다 — 보증금과 월세액이 둘 다 있어야 한다
    let sum = 0;
    let count = 0;
    rentMonthly.forEach((row) => {
      const n = Number(row.wolse_count) || 0;
      const deposit = Number(row.avg_wolse_deposit) || 0;
      const monthly = Number(row.avg_monthly_rent) || 0;
      if (n > 0 && monthly > 0) {
        sum += toJeonseEquivalent(deposit, monthly) * n;
        count += n;
      }
    });
    if (count === 0) return null;
    return {
      trade: trade.value,
      rent: sum / count,
      rentCount: count,
      tradeCount: trade.count,
      converted: true,
    };
  }, [tradeMonthly, rentMonthly]);

  /**
   * 거래 한 건씩 **그때까지의 최고가인지**와 **직전 거래 대비 얼마인지**.
   *
   * <p>목록은 최근 것이 위라 <b>아래(오래된 것)부터</b> 훑으며 최고가와 직전 금액을 들고 온다.
   * 전월세는 <b>전세끼리만</b> 견준다 — 월세와 섞으면 보증금이 작은 월세가 "폭락"으로 보인다.
   *
   * <p><b>"신고가" 는 받아 둔 기록(최근 500건) 안에서라는 뜻이다.</b> 더 오래된 거래는 받지
   * 않으므로 말풍선에 그 사실을 적는다 — 그냥 "신고가" 로만 두면 원천이 보증한 값으로 읽힌다.
   */
  const dealMarks = useMemo(() => {
    const amountOf = (row) => {
      if (mode === "trade") return Number(row.deal_amount) || 0;
      // 전월세는 전세(월세 0)만 견준다
      return Number(row.monthly_rent) > 0 ? 0 : Number(row.deposit) || 0;
    };
    const marks = new Array(dealRows.length).fill(null);
    let best = 0;
    let prev = 0;
    for (let i = dealRows.length - 1; i >= 0; i -= 1) {
      const amount = amountOf(dealRows[i]);
      if (amount <= 0) continue;
      marks[i] = {
        high: best > 0 && amount > best,
        diff: prev > 0 ? ((amount - prev) / prev) * 100 : null,
      };
      if (amount > best) best = amount;
      prev = amount;
    }
    return marks;
  }, [dealRows, mode]);

  /*
    거래 내역의 **몸통에 생긴 스크롤 막대 두께**를 재어 머리말 오른쪽에 같은 여백을 준다
    (2026-12-09). 머리말과 몸통이 다른 상자라 이걸 맞추지 않으면 마지막 칸이 막대 두께만큼
    어긋난다. 운영체제·브라우저마다 두께가 달라 값을 적어 두지 않고 **실제로 잰다**(막대가
    겹쳐 뜨는 환경이면 0 이고, 그때는 여백도 없는 것이 맞다).
  */
  const dealBodyRef = useRef(null);
  const [dealScrollbar, setDealScrollbar] = useState(0);
  /*
    **매 렌더 뒤에 다시 잰다.** 처음에는 "거래 내역이 바뀔 때만" 재게 했는데 **늘 0 이 나왔다**
    (상자가 아직 제 크기를 갖기 전에 재는 경우가 있다). 값이 같으면 상태를 바꾸지 않으므로
    다시 그리는 일이 되풀이되지 않는다.
  */
  useLayoutEffect(() => {
    const box = dealBodyRef.current;
    const width = box ? Math.max(0, box.offsetWidth - box.clientWidth) : 0;
    setDealScrollbar((prev) => (prev === width ? prev : width));
  });

  /**
   * 이 단지의 전월세에 보증금이 하나도 없는지.
   *
   * <p>보증금 자리에 "-" 만 찍으면 <b>거래가 없는 달</b>로 읽힌다 — 건수는 있는데 금액만
   * 없다는 것을 글로 알린다.
   *
   * <p><b>이것은 이제 드문 경우다</b>(2026-12-08 확인). 한때 수집기가 금액의 천 단위 쉼표를
   * 떼지 않아 보증금이 대부분 비어 있었는데, 버그를 고치고 다시 받아 지금은 <b>99.9%</b> 가
   * 채워져 있다(연도별로도 비어 있는 비율이 0.4% 아래다). 그러니 여기에 걸리는 단지는
   * 적재 문제가 아니라 <b>원천에 금액이 없는 거래</b>로 본다 — 안내 문구도 그렇게 적는다.
   */
  const depositMissing = useMemo(
    () =>
      rentMonthly.length > 0 &&
      rentMonthly.every((row) => !row.avg_jeonse_deposit && !row.avg_wolse_deposit),
    [rentMonthly]
  );

  // 큰 숫자 한 줄 — 매매는 거래가, 전월세는 전세 보증금(없으면 월세액)이다
  const headline = useMemo(() => {
    if (!latest) return { label: "", value: loading ? "…" : "거래 없음" };
    if (mode === "trade") return { label: "최근 달 평균 매매가", value: formatManwon(latest.avg_amount) };
    if (latest.avg_jeonse_deposit) {
      return { label: "최근 달 평균 전세 보증금", value: formatManwon(latest.avg_jeonse_deposit) };
    }
    if (latest.avg_monthly_rent) {
      return {
        label: "최근 달 평균 월세",
        value: `${Math.round(Number(latest.avg_monthly_rent)).toLocaleString()}만`,
      };
    }
    return { label: "최근 달 전월세", value: `${formatCount(latest.deal_count)}건` };
  }, [latest, mode, loading]);

  return (
    <div style={detailStyle}>
      <div style={headStyle}>
        <div style={{ minWidth: 0 }}>
          <div style={titleStyle}>{(detail && detail.apt_nm) || aptNm || aptSeq}</div>
          <div style={addressStyle}>
            {detail
              ? [detail.umd_nm, detail.jibun, detail.build_year ? `${detail.build_year}년 준공` : ""]
                  .filter(Boolean)
                  .join(" · ")
              : /* 읍면동은 핀에서 이미 받은 값이라 기다릴 필요가 없다 — 머리말이 바로 의미를 갖는다 */
                [umdNm, "불러오는 중…"].filter(Boolean).join(" · ")}
          </div>
          {/*
            지도에 그려진 주황 테두리가 덮는 넓이.

            **"단지 면적"이라고 단정하지 말 것.** 테두리는 그 단지의 지번으로 받은 **건물 외곽**을
            두르고 다듬은 값이라, ① 등기상 대지면적과 다르고 ② 여러 지번에 걸친 큰 단지는 건물
            일부만 받아져 실제보다 작게 나온다(2026-10-21 실측: 파크리오 10,248㎡ — 실제 20만㎡대).
            그래서 "표시 영역"이라고 적고 설명을 달아 둔다.
          */}
          {areaM2 > 0 && (
            <div
              style={areaStyle}
              title="지도에 그려진 주황색 테두리가 덮는 넓이입니다. 건물 외곽 기준이라 등기상 대지면적과 다르고, 여러 지번에 걸친 큰 단지는 건물 일부만 그려져 실제보다 작게 나올 수 있습니다."
            >
              표시 영역 약 <b>{formatArea(areaM2)}</b>
            </div>
          )}
        </div>
        {/*
          제목 줄 오른쪽 = 관심 담기 · 메모 · 닫기(2026-11-25 사용자 요청으로 올라왔다).
          종전에는 머리말 **아래** 별도의 줄이라 좌우 여백이 어긋나 밀려 나온 것처럼 보였고,
          조용한 회색 단추라 있는 줄도 모르고 지나쳤다. 상세에서 가장 먼저 보는 자리에 둔다.
        */}
        <div style={headActionsStyle}>
          <FavoriteBar
            propertyType={propertyType}
            aptSeq={aptSeq}
            umdNm={(detail && detail.umd_nm) || umdNm}
            aptNm={(detail && detail.apt_nm) || aptNm}
            memberReady={memberReady}
            /* 목표가는 **평형 단위**라야 뜻이 있다(24평과 34평이 한 단지에 있다) — 그래서
               이 단지의 평형 목록과 지금 고른 평형을 함께 넘긴다. */
            targetReady={targetReady}
            areas={areas}
            defaultPyeong={pyeong}
            reloadKey={memberBump}
            onChanged={handleMemberChanged}
          />
          {/*
            임장 계획하기(2026-12-15). **임장 기록 앞에 둔다** — 가 보기 전에 쓰는 것이
            다녀와서 쓰는 것보다 먼저다. 표가 없거나 로그인 전이면 스스로 그리지 않는다.
          */}
          <VisitPlanButton
            propertyType={propertyType}
            aptSeq={aptSeq}
            planReady={planReady}
            reloadKey={memberBump}
            onChanged={handleMemberChanged}
          />
          {/*
            임장 체크리스트도 **같은 줄**에 둔다(2026-12-01 사용자 지적: "평수랑 같이 나오니까
            잘 안 보여"). 본문 맨 위 한 줄 막대였을 때는 바로 아래 평형 조각들과 같은 줄처럼
            보여 묻혔다. 관심·메모·목표가와 한 묶음으로 보이는 쪽이 찾기 쉽다.
          */}
          <VisitReview
            propertyType={propertyType}
            aptSeq={aptSeq}
            reviewReady={reviewReady}
            fileReady={reviewFileReady}
            extraReady={reviewExtraReady}
            askingReady={reviewAskingReady}
            onChanged={handleMemberChanged}
            openSignal={reviewOpenSignal}
            /* 보고서 머리말에 넣을 값 — 여기서 이미 들고 있으므로 다시 묻지 않는다 */
            complex={{
              aptNm: (detail && detail.apt_nm) || aptNm,
              sggNm: detail && detail.sgg_nm,
              umdNm: (detail && detail.umd_nm) || umdNm,
              jibun: detail && detail.jibun,
              buildYear: detail && detail.build_year,
            }}
          />
          <button
            type="button"
            style={closeStyle}
            onClick={onClose}
            title="닫고 단지 목록으로"
            aria-label="닫고 단지 목록으로"
          >
            ✕
          </button>
        </div>
      </div>

      {/*
        내 임장 기록 — **머리말 바로 아래 폭을 꽉 채운 띠**다(2026-12-15).

        자리와 모양을 두 번 고쳤다. ① 본문 맨 위에 쌓은 상자 → 점수를 안 매긴 기록에서
        빈 상자로 보였다 ② 같은 자리에 둥근 한 줄 → **바로 아래 평형 조각과 생김새가 같아
        한 덩어리로 읽혔고 눈에 띄지 않았다**(사용자 지적: "지금도 아래 평수랑 겹쳐 그리고
        ui가 눈에 띄지않아").

        - **본문 밖으로 꺼낸다.** 본문 여백 안에 있는 한 조각들과 같은 줄로 보인다. 머리말과
          본문 사이에 두고 **좌우 여백을 두지 않아**(둥근 모서리도 없다) 패널을 가로지르는
          띠가 된다 — 패널 안의 어떤 조각과도 모양이 겹치지 않는다.
        - **색은 별과 같은 노랑 계열**(`warnSoft`·`warnLine`). 평형 조각과 매매 단추가 파랑이라
          파랑을 쓰면 또 섞인다. 단지 영역 배지(주황)는 머리말 **안**의 작은 배지라 자리가 다르다.
        - 점수를 매긴 기록이면 노랑, 아직이면 **같은 자리에 조용한 띠**로 둔다. 자리를 비우지
          않는 이유는 종전과 같다 — 없으면 그런 기능이 있는 줄도 모르고 지나간다.
      */}
      {canReview && (
        <button
          type="button"
          style={myReview ? myReviewBandOnStyle : myReviewBandStyle}
          onClick={() => setReviewOpenSignal((prev) => prev + 1)}
          title={myReview ? "임장 기록 고치기" : "임장 기록 남기기"}
        >
          <span style={myReview ? myReviewMarkOnStyle : myReviewMarkStyle} aria-hidden="true">
            📋
          </span>
          {myReview ? (
            <>
              {myReview.score_avg != null && (
                <span style={myReviewAvgStyle}>
                  <Stars value={Math.round(Number(myReview.score_avg))} size="0.74rem" />
                  <b>{Number(myReview.score_avg).toFixed(1)}</b>
                </span>
              )}
              {/*
                안 매긴 항목은 빼고 적는다. 하나도 없으면(사진만 남긴 기록) 그 자리에
                무엇이 들어 있는지를 적는다 — 비워 두면 눌러야 할 이유가 보이지 않는다.

                **다녀온 날도 이 칸에 붙인다.** 오른쪽 끝(`myReviewTailStyle`)은 줄어들지
                않으므로, 거기에 날짜까지 두면 좁은 화면에서 띠를 밀어낸다.
              */}
              <span style={myReviewTextStyle}>
                {[
                  scoredItems.length > 0
                    ? scoredItems.map((item) => `${item.label} ${myReview[item.key]}`).join(" · ")
                    : myReview.remark || "점수를 아직 매기지 않았습니다",
                  myReview.visit_date ? `${myReview.visit_date} 다녀옴` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              <span style={myReviewTailOnStyle}>임장 기록 수정하기 ›</span>
            </>
          ) : (
            <>
              {/*
                **무엇을 누르는 단추인지 글로 적는다**(2026-12-15 사용자 요청). 종전에는
                "점수를 남겨 두세요" 였는데, 이 띠를 눌러서 무엇을 하는지가 분명하지 않았다.
              */}
              <span style={myReviewTextWrapStyle}>
                임장 기록을 하지 않았습니다. 클릭해서 진행해 주세요
              </span>
              <span style={myReviewTailStyle}>임장 기록하기 ›</span>
            </>
          )}
        </button>
      )}

      {error ? (
        <p style={errorStyle}>{error}</p>
      ) : !detail || !firstLoaded ? (
        /* 값이 하나씩 생기는 것처럼 보이지 않게, 들어올 모양과 같은 회색 틀을 먼저 깔아 둔다 */
        <div style={bodyStyle}>
          <DetailSkeleton />
        </div>
      ) : (
        <div style={bodyStyle}>
          {/* 평형 — 전용면적 기준임을 함께 적는다 */}
          {areas.length > 0 && (
            <div style={chipRowStyle}>
              {areas.map((area) => (
                <button
                  key={area.pyeong}
                  type="button"
                  style={area.pyeong === pyeong ? chipActiveStyle : chipStyle}
                  onClick={() => setPyeong(area.pyeong)}
                  title={`전용 ${Math.round(area.area_min)}~${Math.round(area.area_max)}㎡ · ${
                    tradeMissing ? "전월세" : "거래"
                  } ${formatCount(tradeMissing ? area.rent_count : area.deal_count)}건`}
                >
                  {area.pyeong}평
                </button>
              ))}
              <button
                type="button"
                style={pyeong === null ? chipActiveStyle : chipStyle}
                onClick={() => setPyeong(null)}
              >
                전체 평형
              </button>
            </div>
          )}

          {/* 매매 거래가 아예 없는 단지(단지 표 44,616개 중 3,053개)는 그 사실을 먼저 알린다 —
              매매 탭이 비어 있으면 "조회가 안 된다"로 읽힌다. 2026-11-17 전국 검색에서 발견. */}
          {tradeMissing && (
            <p style={noTradeNoteStyle}>
              이 단지는 <b>매매 거래 기록이 없습니다</b> — 전월세 {formatCount(detail.rent_count)}건만 있습니다.
            </p>
          )}

          <div style={modeRowStyle}>
            <div style={{ display: "flex", gap: "0.25rem" }}>
              {[
                ["trade", "매매"],
                ["rent", "전월세"],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  style={mode === key ? modeActiveStyle : modeStyle}
                  onClick={() => setMode(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              style={periodStyle}
              onClick={() => setWholePeriod((prev) => !prev)}
              title="표와 차트에 담을 기간을 바꿉니다"
            >
              {wholePeriod ? "전체 기간 ▾" : "고른 기간 ▾"}
            </button>
          </div>

          <div style={headlineStyle}>
            <span style={headlineLabelStyle}>
              {headline.label || (mode === "trade" ? "매매" : "전월세")}
              {currentArea ? ` · ${currentArea.pyeong}평(전용 ${Math.round(currentArea.area_min)}㎡)` : ""}
            </span>
            <span style={headlineValueStyle}>{headline.value}</span>
            <span style={headlineSubStyle}>
              {latest
                ? `${formatYmLong(latest.ym)} · ${formatCount(latest.deal_count)}건`
                : loading
                  ? "불러오는 중…"
                  : "이 기간에 거래가 없습니다"}
            </span>
          </div>

          {/*
            **전세가율** — 매매·전월세를 엮어 "얼마를 들고 들어가야 하나"를 바로 보여 준다
            (2026-12-09 사용자 요청). 두 표를 이미 받아 두고도 쓰지 않던 값이다. 매매와 전월세
            어느 탭에서나 같은 자리에 둔다 — 탭을 옮겨 가며 머리로 나누게 할 이유가 없다.
          */}
          {gapInfo && (
            <div style={gapBoxStyle}>
              <div style={gapHeadStyle}>
                <span style={gapTitleStyle}>
                  전세가율
                  {currentArea ? ` · ${currentArea.pyeong}평` : ""}
                </span>
                <span style={gapRatioStyle}>{Math.round((gapInfo.rent / gapInfo.trade) * 100)}%</span>
              </div>
              <div style={gapRowStyle}>
                <span style={gapCellStyle}>
                  <b style={gapCellValueStyle}>{formatManwonShort(gapInfo.trade)}</b>
                  <span style={cellSubStyle}>매매 평균</span>
                </span>
                <span style={gapCellStyle}>
                  <b style={{ ...gapCellValueStyle, color: colors.teal }}>
                    {formatManwonShort(gapInfo.rent)}
                  </b>
                  <span style={cellSubStyle}>{gapInfo.converted ? "월세 환산 전세" : "전세 평균"}</span>
                </span>
                <span style={gapCellStyle}>
                  <b style={{ ...gapCellValueStyle, color: colors.warn }}>
                    {formatManwonShort(Math.max(0, gapInfo.trade - gapInfo.rent))}
                  </b>
                  <span style={cellSubStyle}>갭(차액)</span>
                </span>
              </div>
              <p style={gapNoteStyle}>
                {wholePeriod ? "전체 기간" : "고른 기간"}의 매매 {formatCount(gapInfo.tradeCount)}건 ·
                {gapInfo.converted ? " 월세 " : " 전세 "}
                {formatCount(gapInfo.rentCount)}건을 건수로 가중해 낸 평균입니다.
                {gapInfo.converted
                  ? " 전세 거래가 없어 월세를 전환율 연 5%로 환산했습니다."
                  : ""}
              </p>
            </div>
          )}

          {/*
            **주변 환경**(2026-12-09) — 학교는 초·중·고를 나눠 이름까지 보여 준다.
            "초등학교를 품은 아파트" 인지는 개수가 아니라 **어느 학교가 몇 m 인지**로만 안다.
            거리는 **직선거리**이므로 실제로 걷는 길은 더 길다 — 그 사실을 아래에 적는다.
          */}
          {nearby && nearby.ready && nearby.coordinates_ready && nearby.items.length > 0 && (
            <div style={gapBoxStyle}>
              <div style={gapHeadStyle}>
                <span style={gapTitleStyle}>주변 환경</span>
                <span style={nearbyNoteStyle}>직선거리</span>
              </div>
              <div style={nearbyGridStyle}>
                {nearby.items
                  .filter((item) => item.distance_m !== null && item.distance_m !== undefined)
                  .map((item) => (
                    <div key={item.kind} style={nearbyRowStyle}>
                      <span style={nearbyLabelStyle}>{item.label}</span>
                      <span style={nearbyNameStyle} title={item.name || ""}>
                        {item.name || "-"}
                      </span>
                      <span style={nearbyDistStyle}>
                        {formatMeters(item.distance_m)}
                        <span style={nearbyWalkStyle}>도보 {item.walk_min}분</span>
                      </span>
                    </div>
                  ))}
              </div>
              <p style={gapNoteStyle}>
                걸어서 가는 길은 이보다 멉니다 · 반경 {nearby.radius_m}m 안{" "}
                {nearby.items
                  .filter((item) => Number(item.count_in_radius) > 0)
                  .map((item) => `${item.label} ${item.count_in_radius}`)
                  .join(" · ") || "시설 없음"}
              </p>
            </div>
          )}

          <div style={chartBoxStyle}>
            {mode === "trade" ? (
              <TrendChart items={tradeMonthly} lineKey="avg_amount" lineLabel="평균 거래가" />
            ) : (
              /* 보증금이 비어 있는 구간에서는 선이 바닥에 붙어 아무것도 알려 주지 못한다 —
                 그때는 남아 있는 값(월세액)을 그린다. 막대(건수)는 어느 쪽이든 그대로다. */
              <TrendChart
                items={rentMonthly}
                lineKey={depositMissing ? "avg_monthly_rent" : "avg_jeonse_deposit"}
                lineLabel={depositMissing ? "평균 월세액" : "평균 전세 보증금"}
                lineColor={colors.teal}
                barColor={colors.tealBar}
              />
            )}
          </div>

          {/* 월 단위 표 — 이 팝업의 본체다 */}
          <h4 style={subTitleStyle}>{mode === "trade" ? "월별 매매" : "월별 전월세"}</h4>
          {mode === "rent" && depositMissing && (
            <p style={warnStyle}>
              이 단지는 보증금이 적혀 있지 않습니다 — 원천(국토교통부)에 금액이 없는 거래입니다.
              <b> 건수와 월세액은 정상</b>입니다.
            </p>
          )}
          {rows.length === 0 ? (
            <p style={noteStyle}>{loading ? "불러오는 중…" : "표시할 거래가 없습니다."}</p>
          ) : mode === "trade" ? (
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>월</th>
                  <th style={thNumStyle}>건수</th>
                  <th style={thNumStyle}>평균</th>
                  <th style={thNumStyle}>최저~최고</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.ym}>
                    <td style={tdStyle}>{formatYm(row.ym)}</td>
                    <td style={tdNumStyle}>{formatCount(row.deal_count)}</td>
                    <td style={{ ...tdNumStyle, fontWeight: 600, color: colors.accent }}>
                      {formatManwonShort(row.avg_amount)}
                    </td>
                    <td style={tdNumStyle}>
                      {formatManwonShort(row.min_amount)} ~ {formatManwonShort(row.max_amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={thStyle}>월</th>
                  <th style={thNumStyle}>전세</th>
                  <th style={thNumStyle}>월세 (보증금/월)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.ym}>
                    <td style={tdStyle}>{formatYm(row.ym)}</td>
                    <td style={tdNumStyle}>
                      {row.jeonse_count > 0 ? (
                        <>
                          <strong style={{ color: colors.teal }}>
                            {row.avg_jeonse_deposit
                              ? formatManwonShort(row.avg_jeonse_deposit)
                              : `${formatCount(row.jeonse_count)}건`}
                          </strong>
                          <span style={cellSubStyle}>
                            {row.avg_jeonse_deposit ? `${formatCount(row.jeonse_count)}건` : "보증금 없음"}
                          </span>
                        </>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td style={tdNumStyle}>
                      {row.wolse_count > 0 ? (
                        <>
                          <strong>
                            {row.avg_wolse_deposit ? `${formatManwonShort(row.avg_wolse_deposit)} / ` : ""}
                            {Math.round(Number(row.avg_monthly_rent) || 0).toLocaleString()}만
                          </strong>
                          <span style={cellSubStyle}>{formatCount(row.wolse_count)}건</span>
                        </>
                      ) : (
                        "-"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {/*
            거래 내역 — 계약 한 건씩. 매매·전월세 둘 다 있고 탭을 따라 바뀐다(2026-11-11).
            종전에는 매매 12건만 "최근 거래"로 보여 줬다. 기록이 수백 건인 단지도 있어
            **높이를 제한한 상자 안에서 스크롤**한다 — 패널 전체가 끝없이 길어지면 아래쪽
            안내문까지 내려가야 보인다. 표 머리말은 위에 붙여(sticky) 스크롤 중에도
            어느 칸인지 보이게 한다.
          */}
          <div style={subTitleRowStyle}>
            <h4 style={subTitleInlineStyle}>거래 내역</h4>
            {dealRows.length > 0 && (
              <span style={countBadgeStyle}>
                {formatCount(dealRows.length)}건{dealRows.length >= TRADE_LIMIT ? "+" : ""}
              </span>
            )}
          </div>
          {dealRows.length === 0 ? (
            <p style={noteStyle}>{loading ? "불러오는 중…" : "표시할 거래 내역이 없습니다."}</p>
          ) : (
            <>
              {/*
                **머리말과 몸통을 따로 둔다**(2026-12-09 사용자 요청). 종전에는 한 상자 안에서
                머리말만 위에 붙였는데(sticky), 그러면 **스크롤 막대가 머리말 옆까지** 올라와
                머리말이 반쯤 잘려 보였다. 지금은 머리말은 스크롤되지 않는 칸에 두고 **몸통만**
                스크롤한다 — 막대도 몸통 높이에만 생긴다.

                두 표의 칸 너비를 맞추려면 **`tableLayout: fixed` + 같은 `colgroup`** 이 필요하다
                (각자 내용에 맞춰 너비를 정하면 머리말과 몸통이 어긋난다). 몸통에 생긴
                스크롤 막대 두께만큼 머리말 오른쪽에 **같은 여백**을 줘 마지막 칸을 맞춘다.
              */}
              <div style={dealBoxStyle}>
                <div style={dealHeadBoxStyle(dealScrollbar)}>
                  <table style={dealTableStyle}>
                    <DealCols />
                    <thead>
                      <tr>
                        <th style={dealThStyle}>계약일</th>
                        <th style={dealThNumStyle}>층</th>
                        <th style={dealThNumStyle}>전용(㎡)</th>
                        <th style={dealThNumStyle}>{mode === "trade" ? "거래가" : "보증금 / 월세"}</th>
                      </tr>
                    </thead>
                  </table>
                </div>
                <div ref={dealBodyRef} style={dealBodyBoxStyle}>
                  <table style={dealTableStyle}>
                    <DealCols />
                    <tbody>
                    {dealRows.map((row, idx) => (
                      <tr key={`${row.deal_year}-${row.deal_month}-${row.deal_day}-${idx}`}>
                        <td style={tdStyle}>
                          {String(row.deal_year).slice(2)}.{String(row.deal_month).padStart(2, "0")}.
                          {String(row.deal_day).padStart(2, "0")}
                        </td>
                        <td style={tdNumStyle}>{row.floor}</td>
                        <td style={tdNumStyle}>{Number(row.exclu_use_ar).toFixed(1)}</td>
                        {mode === "trade" ? (
                          <td style={{ ...tdNumStyle, fontWeight: 600 }}>
                            {formatManwon(row.deal_amount)}
                            <DealMark mark={dealMarks[idx]} />
                          </td>
                        ) : (
                          <td style={tdNumStyle}>
                            <strong style={{ color: Number(row.monthly_rent) > 0 ? colors.text : colors.teal }}>
                              {row.deposit ? formatManwon(row.deposit) : "보증금 없음"}
                              {Number(row.monthly_rent) > 0
                                ? ` / ${Number(row.monthly_rent).toLocaleString()}만`
                                : ""}
                            </strong>
                            {/* 월세는 보증금만 보면 전세보다 싸 보인다 — 전세로 환산한 값을 함께 적는다 */}
                            {Number(row.monthly_rent) > 0 && (
                              <span style={cellSubStyle} title="보증금 + 월세 × 12 ÷ 연 5%(가정)">
                                전세로 치면 {formatManwonShort(toJeonseEquivalent(row.deposit, row.monthly_rent))}
                              </span>
                            )}
                            <span style={cellSubStyle}>
                              {Number(row.monthly_rent) > 0 ? "월세" : "전세"}
                              {row.contract_type ? ` · ${row.contract_type}` : ""}
                            </span>
                            <DealMark mark={dealMarks[idx]} />
                          </td>
                        )}
                      </tr>
                    ))}
                    </tbody>
                  </table>
                </div>
              </div>
              {dealRows.length >= TRADE_LIMIT && (
                <p style={moreNoteStyle}>
                  가장 최근 {formatCount(TRADE_LIMIT)}건까지 보여 줍니다 — 더 오래된 거래도 있습니다.
                </p>
              )}
            </>
          )}

          <p style={footNoteStyle}>
            평형은 <b>분양 평형</b>입니다 — 원천에 전용면적만 있어 통상 전용률(75%)로 환산한 값이라
            전용 ㎡를 함께 적습니다. 전세는 월세가 0인 계약입니다.
          </p>
        </div>
      )}
    </div>
  );
}

export default ComplexDetail;

/**
 * 불러오는 동안의 자리맞춤.
 *
 * <p>내용은 호출 두 번에 걸쳐 들어온다(단지 기본 → 월별·최근 거래). 그동안 빈 칸을 두면 값이
 * <b>없다가 갑자기 생기는</b> 것처럼 보이고, "불러오는 중" 글자만 두면 창 안이 텅 비어 보인다.
 * 그래서 들어올 모양과 같은 회색 틀을 먼저 깔고, 다 들어오면 한 번에 바꿔 끼운다.
 *
 * <p>키프레임을 쓰지 않는 저장소 규칙 때문에 반짝임은 타이머로 투명도만 오가게 만든다
 * (`LoadingBar` 와 같은 방법). 멈춘 화면으로 보이지 않게 하려는 최소한의 움직임이다.
 */
function DetailSkeleton() {
  const [dim, setDim] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => setDim((prev) => !prev), 700);
    return () => clearInterval(timer);
  }, []);

  const box = (extra) => ({ ...skeletonBoxStyle, opacity: dim ? 0.55 : 0.9, ...extra });

  return (
    <div aria-busy="true">
      {/* 평형 버튼 자리 */}
      <div style={{ display: "flex", gap: "0.25rem" }}>
        {[44, 44, 62].map((width, idx) => (
          <span key={idx} style={box({ width: `${width}px`, height: "22px", borderRadius: "999px" })} />
        ))}
      </div>
      {/* 매매/전월세 탭 + 기간 자리 */}
      <div style={{ display: "flex", gap: "0.25rem", marginTop: "0.6rem" }}>
        <span style={box({ width: "58px", height: "26px" })} />
        <span style={box({ width: "66px", height: "26px" })} />
      </div>
      {/* 큰 숫자 한 줄 자리 */}
      <div style={box({ height: "74px", marginTop: "0.6rem", borderRadius: "10px" })} />
      {/* 추세 차트 자리 */}
      <div style={box({ height: "108px", marginTop: "0.6rem" })} />
      {/* 월별 표 자리 */}
      <div style={box({ width: "84px", height: "13px", margin: "0.9rem 0 0.5rem" })} />
      {[0, 1, 2, 3, 4, 5].map((idx) => (
        <div key={idx} style={box({ height: "13px", marginBottom: "0.45rem" })} />
      ))}
    </div>
  );
}

const skeletonBoxStyle = {
  display: "block",
  background: colors.raisedHover,
  borderRadius: "8px",
  transition: "opacity 0.6s ease",
};

/**
 * 상세 보기 틀 — 왼쪽 패널 안을 가득 채운다(패널이 자리와 크기를 정한다).
 *
 * 본문만 스크롤하도록 세로 flex 로 두고, 테두리·그림자는 패널이 이미 갖고 있어 넣지 않는다.
 */
const detailStyle = {
  display: "flex",
  flexDirection: "column",
  width: "100%",
  height: "100%",
  minHeight: 0,
  background: colors.raised,
};

const headStyle = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "0.6rem",
  padding: "0.7rem 0.85rem 0.6rem",
  borderBottom: `1px solid ${colors.line}`,
  background: colors.raised,
};

const titleStyle = {
  fontFamily: "Poppins, Inter, sans-serif",
  fontSize: "1.02rem",
  fontWeight: 700,
  color: colors.text,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const addressStyle = { marginTop: "0.2rem", fontSize: "0.82rem", color: colors.textSoft, lineHeight: 1.45 };

/**
 * 단지 영역 넓이 — 지도 테두리 색(주황)과 같은 계열로 적어 "저 테두리의 값"임을 잇는다.
 *
 * <p><b>어두운 바탕에서는 진한 주황(`#9a3412`)이 묻힌다</b>(2026-11-24 사용자 지적 — 글자가
 * 거의 안 보였다). 같은 "주황 계열" 을 유지하되 **밝은 쪽**으로 뒤집는다.
 */
const areaStyle = {
  marginTop: "0.35rem",
  fontSize: "0.78rem",
  color: colors.areaText,
  background: colors.warnSoft,
  border: `1px solid ${colors.areaLine}`,
  borderRadius: "6px",
  padding: "0.15rem 0.4rem",
  display: "inline-block",
};

// 관심·메모·닫기가 제목 줄 오른쪽에 함께 선다. 제목이 길어져도(ellipsis) 이쪽은 줄지 않는다.
const headActionsStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.3rem",
  flexShrink: 0,
};

const closeStyle = {
  border: `1px solid ${colors.line}`,
  background: colors.raised,
  borderRadius: "8px",
  width: "26px",
  height: "26px",
  cursor: "pointer",
  color: colors.textSoft,
  flexShrink: 0,
};

// 높이는 패널이 정하고(위 detailStyle), 본문은 남은 자리를 채우며 그 안에서만 스크롤한다.
// `minHeight: 0` 이 없으면 flex 자식이 내용 높이만큼 부풀어 창을 밀어낸다.
const bodyStyle = {
  padding: "0.7rem 0.85rem 0.9rem",
  flex: "1 1 auto",
  minHeight: 0,
  overflowY: "auto",
};

const chipRowStyle = { display: "flex", flexWrap: "wrap", gap: "0.35rem" };

// 칩이 작아 누르기도 읽기도 어려웠다(2026-10-28 가독성 지적) — 글씨와 여백을 올렸다
const chipStyle = {
  border: `1px solid ${colors.line}`,
  borderRadius: "999px",
  padding: "0.3rem 0.75rem",
  fontSize: "0.85rem",
  fontWeight: 500,
  background: colors.raised,
  color: colors.textSoft,
  cursor: "pointer",
  lineHeight: 1.3,
};

const chipActiveStyle = { ...chipStyle, background: colors.accentSoft, border: "1px solid #2563eb", color: colors.accent, fontWeight: 600 };

const modeRowStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "0.4rem",
  marginTop: "0.6rem",
};

const modeStyle = {
  border: `1px solid ${colors.line}`,
  borderRadius: "8px",
  padding: "0.35rem 0.9rem",
  fontSize: "0.875rem",
  background: colors.raised,
  color: colors.textSoft,
  cursor: "pointer",
};

const modeActiveStyle = { ...modeStyle, background: colors.accentSolid, border: `1px solid ${colors.accentSolid}`, color: "#ffffff", fontWeight: 600 };

const periodStyle = {
  border: `1px solid ${colors.line}`,
  borderRadius: "8px",
  padding: "0.35rem 0.7rem",
  fontSize: "0.82rem",
  background: colors.raised,
  color: colors.textSoft,
  cursor: "pointer",
};

const headlineStyle = {
  marginTop: "0.7rem",
  padding: "0.75rem 0.9rem",
  background: colors.raised,
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  display: "flex",
  flexDirection: "column",
  gap: "0.1rem",
};

const headlineLabelStyle = { fontSize: "0.82rem", color: colors.textSoft, lineHeight: 1.4 };
const headlineValueStyle = {
  fontSize: "1.5rem",
  fontWeight: 700,
  color: colors.accent,
  lineHeight: 1.25,
  letterSpacing: "-0.015em",
  fontVariantNumeric: "tabular-nums",
};
const headlineSubStyle = { fontSize: "0.8rem", color: colors.textSoft, lineHeight: 1.45 };

const chartBoxStyle = { marginTop: "0.6rem" };

/** 거리 표기. 1km 가 넘으면 m 로 적어도 읽히지 않는다(1,240m → 1.2km). */
function formatMeters(m) {
  const value = Number(m);
  if (!Number.isFinite(value)) return "-";
  if (value >= 1000) return `${(value / 1000).toFixed(1)}km`;
  return `${value}m`;
}

/* ---------- 내 임장 기록 띠(2026-12-15) ----------
   **머리말과 본문 사이를 가로지르는 띠**다. 좌우 여백도 둥근 모서리도 두지 않아
   패널 안의 어떤 조각(평형 · 매매 단추 · 카드)과도 모양이 겹치지 않는다.
   색은 별과 같은 노랑 — 파랑은 평형 · 매매 단추가 이미 쓰고 있다. */
const myReviewBandStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.45rem",
  width: "100%",
  minWidth: 0,
  textAlign: "left",
  padding: "0.5rem 0.85rem",
  border: "none",
  borderBottom: `1px solid ${colors.line}`,
  background: "rgba(148, 178, 232, 0.07)",
  color: colors.textSoft,
  cursor: "pointer",
  font: "inherit",
  lineHeight: 1.3,
};

const myReviewBandOnStyle = {
  ...myReviewBandStyle,
  background: colors.warnSoft,
  borderBottom: `1px solid ${colors.warnLine}`,
  color: colors.text,
};

/* 왼쪽 표식 — 머리말의 📋 단추와 같은 그림이라 "그 기록" 임이 이어진다 */
const myReviewMarkStyle = {
  flex: "0 0 auto",
  fontSize: "0.82rem",
  opacity: 0.55,
};

const myReviewMarkOnStyle = { ...myReviewMarkStyle, opacity: 1 };

const myReviewAvgStyle = {
  flex: "0 0 auto",
  display: "inline-flex",
  alignItems: "center",
  gap: "0.25rem",
  fontSize: "0.78rem",
  fontWeight: 700,
  color: colors.warn,
};

/* 가운데 칸만 줄어든다 — 넘치면 말줄임해 띠가 두 줄로 늘어나지 않게 한다 */
const myReviewTextStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  fontSize: "0.76rem",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

/*
  기록이 없을 때의 안내만 **줄바꿈을 허용한다.** 글이 늘 같아 높이가 출렁일 일이 없고,
  좁은 화면(폰 390px)에서는 한 줄에 다 들어가지 않아 말줄임하면 **무엇을 하라는 글인지가
  잘린다**(실측). 기록이 있을 때는 내용이 단지마다 달라 종전대로 한 줄에서 말줄임한다.
*/
const myReviewTextWrapStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  fontSize: "0.76rem",
  lineHeight: 1.35,
};

/* 오른쪽 끝은 **무엇을 하는 단추인지** 적는 자리다. 옅은 회색으로 두면 설명으로 읽혀
   누를 수 있다는 것이 보이지 않으므로 강조색을 쓴다. 줄어들지 않게 둔다. */
const myReviewTailStyle = {
  flex: "0 0 auto",
  fontSize: "0.73rem",
  fontWeight: 700,
  color: colors.accent,
};

/* 기록이 있을 때는 띠가 노랑이라 파랑이 겉돈다 — 같은 노랑으로 맞춘다 */
const myReviewTailOnStyle = { ...myReviewTailStyle, color: colors.warn };

const nearbyNoteStyle = { fontSize: "0.72rem", color: colors.textFaint };
const nearbyGridStyle = { display: "flex", flexDirection: "column", gap: "0.2rem" };
const nearbyRowStyle = {
  display: "flex",
  alignItems: "baseline",
  gap: "0.45rem",
  fontSize: "0.82rem",
  // 폰에서도 한 줄로 둔다 — 이름이 길면 그 칸만 줄여 자른다(아래 minWidth: 0).
  minWidth: 0,
};
const nearbyLabelStyle = {
  flex: "0 0 4.2rem",
  color: colors.textSoft,
};
const nearbyNameStyle = {
  flex: "1 1 auto",
  minWidth: 0,
  color: colors.text,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
const nearbyDistStyle = {
  flex: "0 0 auto",
  color: colors.text,
  fontVariantNumeric: "tabular-nums",
  fontWeight: 600,
};
const nearbyWalkStyle = {
  marginLeft: "0.35rem",
  fontSize: "0.72rem",
  fontWeight: 400,
  color: colors.textFaint,
};

const subTitleStyle = {
  fontFamily: "Poppins, Inter, sans-serif",
  fontSize: "0.95rem",
  fontWeight: 600,
  color: colors.text,
  margin: "1.15rem 0 0.45rem",
  letterSpacing: "-0.01em",
};

const noteStyle = { margin: 0, fontSize: "0.84rem", color: colors.textSoft, lineHeight: 1.55 };

/** 소제목 줄 — 왼쪽 제목, 오른쪽 건수. 제목의 바깥 여백은 이 줄이 가진다. */
const subTitleRowStyle = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: "0.5rem",
  margin: "1.15rem 0 0.45rem",
};

const subTitleInlineStyle = { ...subTitleStyle, margin: 0 };

const countBadgeStyle = {
  fontSize: "0.78rem",
  color: colors.textSoft,
  fontVariantNumeric: "tabular-nums",
  flexShrink: 0,
};

const moreNoteStyle = { margin: "0.4rem 0 0", fontSize: "0.76rem", color: colors.textFaint, lineHeight: 1.5 };

const warnStyle = {
  margin: "0 0 0.4rem",
  padding: "0.4rem 0.5rem",
  border: "1px solid #fde68a",
  borderRadius: "8px",
  background: colors.warnSoft,
  fontSize: "0.8rem",
  lineHeight: 1.6,
  color: colors.warn,
};
const errorStyle = { margin: 0, padding: "0.9rem 0.85rem", fontSize: "0.875rem", color: colors.danger };

// 오류가 아니라 **안내**다 — 붉은색을 쓰지 않고 호박색 띠로 둔다.
const noTradeNoteStyle = {
  margin: "0.55rem 0 0",
  padding: "0.5rem 0.65rem",
  borderRadius: "8px",
  background: colors.warnSoft,
  border: "1px solid #fde68a",
  fontSize: "0.82rem",
  lineHeight: 1.5,
  color: colors.warn,
};

// 숫자 표는 **자리폭이 같아야**(tabular-nums) 위아래로 비교된다. 줄 간격이 없어 숫자가
// 뭉쳐 보였고 12.5px 는 작았다(2026-10-28 가독성 지적).
const tableStyle = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "0.84rem",
  fontVariantNumeric: "tabular-nums",
};

const thStyle = {
  textAlign: "left",
  padding: "0.4rem 0.4rem",
  borderBottom: `1px solid ${colors.line}`,
  color: colors.textSoft,
  fontWeight: 600,
  fontSize: "0.78rem",
  whiteSpace: "nowrap",
};

const thNumStyle = { ...thStyle, textAlign: "right" };

const tdStyle = {
  padding: "0.45rem 0.4rem",
  borderBottom: `1px solid ${colors.line}`,
  color: colors.text,
  lineHeight: 1.45,
  whiteSpace: "nowrap",
};

const tdNumStyle = { ...tdStyle, textAlign: "right", fontWeight: 500 };

const cellSubStyle = { display: "block", fontSize: "0.74rem", color: colors.textFaint, lineHeight: 1.35 };

/**
 * 거래 한 건에 붙는 표시 — <b>신고가</b>와 <b>직전 대비</b>.
 *
 * <p>거래 목록이 숫자 나열이라 "이게 비싼 건지 싼 건지" 가 보이지 않았다. 두 가지만 붙여도
 * 흐름이 읽힌다. 색은 시장에서 쓰는 대로 <b>오름 빨강 · 내림 파랑</b>이다.
 *
 * <p>첫 거래(견줄 것이 없는 가장 오래된 한 건)에는 아무것도 붙이지 않는다 — 0% 로 적으면
 * "변동 없음" 으로 읽힌다.
 */
function DealMark({ mark }) {
  if (!mark || (!mark.high && mark.diff === null)) return null;
  const rise = mark.diff !== null && mark.diff > 0;
  return (
    <span style={markRowStyle}>
      {mark.high && (
        <span style={highBadgeStyle} title="받아 둔 기록(최근 500건) 안에서 가장 높은 금액입니다">
          신고가
        </span>
      )}
      {mark.diff !== null && Math.abs(mark.diff) >= 0.05 && (
        <span
          style={{ ...diffBadgeStyle, color: rise ? colors.danger : colors.accent }}
          title="같은 평형의 직전 거래와 견준 값입니다"
        >
          {rise ? "▲" : "▼"} {Math.abs(mark.diff).toFixed(1)}%
        </span>
      )}
    </span>
  );
}

const markRowStyle = {
  display: "flex",
  justifyContent: "flex-end",
  alignItems: "center",
  gap: "0.3rem",
  marginTop: "0.15rem",
};

const highBadgeStyle = {
  fontSize: "0.68rem",
  fontWeight: 700,
  color: colors.warn,
  background: colors.warnSoft,
  border: `1px solid ${colors.warnLine}`,
  borderRadius: "999px",
  padding: "0.02rem 0.32rem",
  lineHeight: 1.5,
  whiteSpace: "nowrap",
};

const diffBadgeStyle = { fontSize: "0.72rem", fontWeight: 600, whiteSpace: "nowrap" };

/*
  전세가율 상자(2026-12-09). 매매·전월세를 엮어 "갭" 을 보여 주는 자리다.
  헤드라인(큰 금액) 바로 아래에 두어 **같은 평형의 두 금액이 위아래로 붙어 보이게** 한다.
*/
const gapBoxStyle = {
  marginTop: "0.5rem",
  padding: "0.55rem 0.7rem",
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  background: colors.raised,
};

const gapHeadStyle = {
  display: "flex",
  alignItems: "baseline",
  justifyContent: "space-between",
  gap: "0.5rem",
};

const gapTitleStyle = { fontSize: "0.8rem", fontWeight: 600, color: colors.textSoft };

const gapRatioStyle = {
  fontSize: "1.25rem",
  fontWeight: 700,
  color: colors.text,
  fontVariantNumeric: "tabular-nums",
};

const gapRowStyle = {
  display: "flex",
  gap: "0.5rem",
  marginTop: "0.35rem",
};

/** 셋이 같은 너비로 나뉜다(`flex: 1` + `minWidth: 0` — 긴 금액이 칸을 밀지 않게). */
const gapCellStyle = { flex: "1 1 0", minWidth: 0 };

const gapCellValueStyle = {
  display: "block",
  fontSize: "0.92rem",
  color: colors.text,
  fontVariantNumeric: "tabular-nums",
};

const gapNoteStyle = {
  margin: "0.4rem 0 0",
  fontSize: "0.72rem",
  color: colors.textFaint,
  lineHeight: 1.45,
};

/*
  거래 내역 상자(2026-11-11 만듦, 2026-12-09 머리말·몸통 분리).

  **높이를 제한하고 안에서만 스크롤한다** — 기록이 수백 건인 단지에서 표를 그대로 늘리면
  패널이 끝없이 길어져 아래 안내문까지 한참 내려가야 한다.

  이 묶음(`dealBoxStyle` 아래)은 **`tableStyle`·`thStyle` 뒤에 두어야 한다** — 위에 두면
  아직 만들어지지 않은 값을 펼치려 해서 화면이 흰 채로 뜬다(module 평가 순서).
*/

/**
 * 거래 내역 상자 — <b>머리말 칸 + 몸통 칸</b>으로 나뉜다(2026-12-09 사용자 요청).
 *
 * <p>종전에는 한 상자 안에서 머리말만 위에 붙였는데(sticky), 그러면 <b>스크롤 막대가 머리말
 * 옆까지</b> 올라와 머리말이 반쯤 잘려 보였다. 지금은 머리말을 스크롤되지 않는 칸에 두고
 * <b>몸통만</b> 스크롤하므로 막대도 몸통 높이에만 생긴다.
 */
const dealBoxStyle = {
  border: `1px solid ${colors.line}`,
  borderRadius: "10px",
  background: colors.raised,
  overflow: "hidden",
};

/**
 * 머리말 칸. <b>몸통의 스크롤 막대 두께만큼 오른쪽에 여백</b>을 줘야 마지막 칸이 맞는다
 * (막대가 없는 환경에서는 0 이라 그대로다).
 */
const dealHeadBoxStyle = (gutter) => ({
  paddingRight: gutter ? gutter + "px" : 0,
  background: colors.raisedSolid,
  borderBottom: `1px solid ${colors.line}`,
});

/**
 * 몸통 칸 — 여기에만 스크롤이 생긴다.
 *
 * <p>`overscrollBehavior: contain` 은 상자 끝에서 패널 전체가 따라 움직이지 않게 막는다
 * (스크롤이 두 겹이라 필요하다). 높이는 머리말(약 2rem)을 뺀 값이라 상자 전체 높이는
 * 종전(19rem)과 비슷하다.
 */
const dealBodyBoxStyle = {
  maxHeight: "17rem",
  overflowY: "auto",
  overflowX: "hidden",
  overscrollBehavior: "contain",
  WebkitOverflowScrolling: "touch",
};

/**
 * 머리말·몸통 두 표의 칸 너비를 맞추는 값.
 *
 * <p><b>`tableLayout: fixed` 와 같은 `colgroup` 이 함께 있어야 한다</b> — 표마다 제 내용에
 * 맞춰 너비를 정하면 머리말과 몸통이 어긋난다.
 */
const dealTableStyle = { ...tableStyle, tableLayout: "fixed" };

const DEAL_COL_WIDTHS = ["25%", "13%", "20%", "42%"];

/** 두 표에 같은 칸 너비를 넣는다(한 곳만 고치면 어긋나므로 함께 쓴다). */
function DealCols() {
  return (
    <colgroup>
      {DEAL_COL_WIDTHS.map((width) => (
        <col key={width} style={{ width }} />
      ))}
    </colgroup>
  );
}

/*
  **머리말 바탕은 불투명한 색을 쓴다**(2026-12-09). 머리말과 몸통을 나누기 전에는 상자와 같은
  `raised`(반투명)를 썼는데, 그 아래로 **행이 지나가며 비쳐** 글자가 두 겹으로 읽혔다.
  지금은 칸이 나뉘어 비칠 일이 없지만, 색은 그때 맞춘 값을 그대로 둔다(머리말이 몸통보다
  한 단 또렷해 구분된다).

  밑줄은 머리말 칸(`dealHeadBoxStyle`)이 그리므로 여기서는 테두리를 지운다.
*/
const dealThStyle = {
  ...thStyle,
  background: colors.raisedSolid,
  border: "none",
};

const dealThNumStyle = { ...dealThStyle, textAlign: "right" };

const footNoteStyle = {
  margin: "1rem 0 0",
  paddingTop: "0.7rem",
  borderTop: `1px dashed ${colors.line}`,
  fontSize: "0.78rem",
  lineHeight: 1.65,
  color: colors.textSoft,
};
