import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  fetchCompareSummary,
  fetchComplexDetail,
  formatCount,
  formatManwon,
  formatManwonShort,
  formatYmLong,
} from "../api";
import { colors, ghostButton, hint, primaryButton } from "../theme";
import { REVIEW_ITEMS, Stars } from "./VisitReview";
import { ASKING_TONE_COLOR, askingRef, listingPlace, listingsOf, pickListing } from "../askingRef";
import { openVisitReportBundle } from "./visitReport";
import ShareLinkButton from "./ShareLinkButton";
import { useShareReady } from "../shareReady";

/**
 * 단지 비교 — 관심 단지 2~4개를 <b>나란히</b> 놓고 본다.
 *
 * <p><b>왼쪽 패널이 아니라 화면 가운데 띄운다.</b> 패널은 380px 라 단지 네 개를 나란히 둘 수
 * 없고, 세로로 쌓으면 "비교" 가 아니라 목록이 된다 — 같은 항목이 같은 줄에 보여야 눈이
 * 가로로 훑으며 비교할 수 있다.
 *
 * <p><b>새 API 를 만들지 않았다.</b> 단지 상세(`/complexes/{aptSeq}`)를 고른 개수만큼 부른다 —
 * 같은 시군구면 서버가 같은 스캔을 함께 쓰고, 2026-11-17 인덱스 덕에 한 건이 1ms 아래다.
 *
 * <p>값이 <b>가장 좋은 칸을 표시</b>한다(가격은 낮은 쪽, 거래·연식은 새 쪽). 숫자만 늘어놓으면
 * 결국 사람이 암산해야 한다.
 */
function ComplexCompare({ propertyType, items, notes, reviews, onClose }) {
  const [details, setDetails] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // 보고서를 만드는 동안(단지마다 기록을 받아 사진을 글자로 바꾸느라 시간이 걸린다)
  const [reporting, setReporting] = useState(false);
  // 비교 요약(2026-12-28). summaryState: loading(틀 문장을 받는 중) · refining(AI 가 다듬는 중) · done · off(그리지 않음)
  const [summary, setSummary] = useState(null);
  const [summaryState, setSummaryState] = useState("loading");
  const [showFacts, setShowFacts] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    Promise.all(
      items.map((item) =>
        fetchComplexDetail(propertyType, item.apt_seq, item.umd_nm)
          .then((data) => [item.apt_seq, data])
          // 한 단지를 못 받아도 나머지는 보여 준다 — 비교가 통째로 날아가면 안 된다
          .catch(() => [item.apt_seq, null])
      )
    )
      .then((pairs) => {
        if (!alive) return;
        const next = {};
        pairs.forEach(([key, value]) => {
          next[key] = value;
        });
        setDetails(next);
      })
      .catch(() => alive && setError("단지 정보를 불러오지 못했습니다."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [propertyType, items]);

  // Esc 로 닫는다 — 가운데 떠 있는 창의 기본 동작이다
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** 대표 평형(그 단지에서 거래가 가장 많은 평형)의 줄을 고른다. */
  const mainArea = (detail) => {
    if (!detail || !detail.areas || detail.areas.length === 0) return null;
    return detail.areas.reduce((best, area) => {
      const score = Number(area.deal_count) || Number(area.rent_count) || 0;
      const bestScore = best ? Number(best.deal_count) || Number(best.rent_count) || 0 : -1;
      return score > bestScore ? area : best;
    }, null);
  };

  const rows = items.map((item) => {
    const detail = details[item.apt_seq];
    const area = mainArea(detail);
    const tradeAvailable = !detail || detail.trade_available !== false;
    return {
      item,
      detail,
      area,
      tradeAvailable,
      pyeong: area ? Number(area.pyeong) : null,
      avgAmount: area && tradeAvailable ? Number(area.avg_amount) : null,
      dealCount: detail ? Number(detail.deal_count) || 0 : 0,
      // 상세 응답에 `rent_count` 는 **매매가 없는 단지에만** 담긴다(매매가 있으면 아예 없다).
      // 그래서 "없음" 과 "모름" 을 가린다 — 없는 값을 0 으로 읽으면 "전월세 없음" 으로 거짓말한다.
      rentCount:
        detail && detail.rent_count !== undefined && detail.rent_count !== null
          ? Number(detail.rent_count)
          : null,
      buildYear: detail ? Number(detail.build_year) || 0 : 0,
      note: notes[item.apt_seq] || "",
      // 임장 기록(2026-12-01). 표가 없거나 안 매겼으면 undefined 다.
      review: (reviews || {})[item.apt_seq] || null,
    };
  });

  // "가장 좋은 값" 찾기 — 없는 값은 비교에서 뺀다
  const best = (values, pick) => {
    const valid = values.filter((v) => Number.isFinite(v) && v > 0);
    if (valid.length < 2) return null;
    return pick === "min" ? Math.min(...valid) : Math.max(...valid);
  };
  const cheapest = best(rows.map((r) => r.avgAmount), "min");
  const newest = best(rows.map((r) => r.buildYear), "max");
  const busiest = best(rows.map((r) => r.dealCount), "max");
  // 점수는 높은 쪽이 좋다. 한 명만 매겼으면 견줄 것이 없어 표시하지 않는다(best 가 그렇게 돈다).
  /*
    호가는 **싼 쪽이 좋다**(평균 매매가와 같은 규칙). 평형이 제각각이면 견주기 어렵지만,
    그 사실은 줄에 적어 두고 숫자 자체는 그대로 견준다.
  */
  /*
    한 단지에 매물이 여러 개일 수 있다(2026-12-17). 칸마다 **대표 평형과 같은 매물 중 가장 싼
    것**을 세운다(`pickListing`) — 아무거나 고르면 24평 호가가 34평 옆에 서서 싸 보인다.
  */
  const listingOf = (row) => (row.review ? pickListing(listingsOf(row.review), row.pyeong) : null);
  const askingOf = (row) => {
    const one = listingOf(row);
    return one ? Number(one.asking_price) : null;
  };
  /*
    **평형이 서로 다르면 가장 싼 값을 꼽지 않는다**(2026-12-16). 24평 호가가 34평보다 싼 것은
    당연한데, 파란 칸이 붙으면 "여기가 더 싸다" 로 읽힌다. 평형이 같을 때만 견준다.
  */
  const askingPyeongs = rows
    .filter((r) => askingOf(r) != null)
    .map((r) => Number(listingOf(r).asking_pyeong) || 0);
  const askingComparable =
    askingPyeongs.length > 1 && askingPyeongs.every((p) => p === askingPyeongs[0]);
  const bestAsking = askingComparable ? best(rows.map(askingOf), "min") : null;

  const bestScore = best(
    rows.map((r) => (r.review && r.review.score_avg != null ? Number(r.review.score_avg) : null)),
    "max"
  );

  /*
    **비교 요약**(2026-12-28). 표를 다 읽지 않아도 "가격은 어디가 낮고 내 평가는 어디가 높다" 가 먼저 보이게
    표 위에 두세 문장을 둔다. 사실은 AI 서버(fast-api-ai)가 이 값으로 정해 둔 규칙대로 뽑고(틀 문장, 곧바로 온다),
    그다음 작은 언어 모델이 그 사실만으로 문장을 다듬는다(CPU 에서 10 ~ 30초). 다듬은 문장은 서버가 숫자 · 이름을
    사실과 대조해 통과한 것만 보내므로, 오지 않으면 틀 문장이 그대로 남는다.
    **숫자와 단지 이름만 보낸다** — 메모 · 한 줄평 · 중개사는 싣지 않는다. 가격을 예측하는 말은 서버가 막는다.
  */
  const nameCount = {};
  rows.forEach((r) => {
    const n = r.item.apt_nm || r.item.apt_seq;
    nameCount[n] = (nameCount[n] || 0) + 1;
  });
  const summaryPayload = rows
    .filter((r) => r.detail)
    .map((r) => {
      const base = r.item.apt_nm || r.item.apt_seq;
      // 이름이 같은 단지가 둘이면 동 이름을 붙인다(문장에서 가려 읽을 수 있게)
      const name = (nameCount[base] > 1 && r.item.umd_nm ? `${base}(${r.item.umd_nm})` : base).slice(0, 40);
      const review = r.review;
      const scores = {};
      if (review) {
        REVIEW_ITEMS.forEach((it) => {
          const v = Number(review[it.key]);
          if (v >= 1 && v <= 5) scores[it.label] = v;
        });
      }
      const listing = listingOf(r);
      const gap =
        listing && Number(listing.asking_ref_count) > 0 && listing.asking_gap_pct != null
          ? Number(listing.asking_gap_pct)
          : null;
      return {
        name,
        pyeong: r.pyeong ? Math.round(r.pyeong) : null,
        avg_amount: r.avgAmount ? Math.round(r.avgAmount) : null,
        trade_available: r.tradeAvailable,
        build_year: r.buildYear || null,
        deal_count: r.dealCount || null,
        score_avg: review && review.score_avg != null ? Number(review.score_avg) : null,
        scores: Object.keys(scores).length ? scores : null,
        asking_gap_pct: Number.isFinite(gap) ? gap : null,
      };
    });
  const summaryKey = !loading && summaryPayload.length >= 2 ? JSON.stringify(summaryPayload) : "";

  useEffect(() => {
    if (!summaryKey) {
      setSummary(null);
      setSummaryState(loading ? "loading" : "off");
      return undefined;
    }
    let alive = true;
    const complexes = JSON.parse(summaryKey);
    setSummaryState("loading");
    fetchCompareSummary(propertyType, complexes, false)
      .then((data) => {
        if (!alive) return undefined;
        if (!data || !data.summary) {
          // 견줄 값이 모자라면(NOT_ENOUGH) 칸을 그리지 않는다
          setSummary(null);
          setSummaryState("off");
          return undefined;
        }
        setSummary({ text: data.summary, by: data.by, facts: data.facts || [] });
        setSummaryState("refining");
        return fetchCompareSummary(propertyType, complexes, true)
          .then((better) => {
            if (!alive) return;
            if (better && better.by === "llm" && better.summary) {
              setSummary({ text: better.summary, by: "llm", facts: better.facts || [] });
            }
            setSummaryState("done");
          })
          .catch(() => alive && setSummaryState("done"));
      })
      .catch(() => {
        // AI 서버가 없거나 옛 판이면(404 · 503) 칸만 빠진다 — 비교 표는 그대로다
        if (!alive) return;
        setSummary(null);
        setSummaryState("off");
      });
    return () => {
      alive = false;
    };
  }, [loading, propertyType, summaryKey]);

  /*
    보고서는 **보고 있는 순서 그대로** 뽑는다. 단지별 임장 기록(점수 · 첨부)은 여기서 들고
    있지 않으므로 보고서 쪽이 단지마다 한 번씩 받아 온다 — **새 API 는 만들지 않았다.**
  */
  // 링크 공유에 담을 단지(2026-12-30). 보고서 머리말과 같은 값이다 — 서버는 이 글을 그대로 머리말에 쓴다
  const shareReady = useShareReady();
  const shareItems = rows.map((row) => ({
    apt_seq: row.item.apt_seq,
    property_type: propertyType,
    apt_nm: row.item.apt_nm,
    sgg_nm: (row.detail && row.detail.sgg_nm) || row.item.sgg_nm,
    umd_nm: row.item.umd_nm || (row.detail && row.detail.umd_nm),
    jibun: row.detail && row.detail.jibun,
    build_year: row.detail && row.detail.build_year,
  }));

  const makeReport = () => {
    if (reporting) return;
    setReporting(true);
    setError("");
    openVisitReportBundle({
      entries: rows.map((row) => ({
        aptSeq: row.item.apt_seq,
        complex: {
          aptNm: row.item.apt_nm,
          sggNm: (row.detail && row.detail.sgg_nm) || row.item.sgg_nm,
          umdNm: row.item.umd_nm || (row.detail && row.detail.umd_nm),
          jibun: row.detail && row.detail.jibun,
          buildYear: row.detail && row.detail.build_year,
        },
        note: row.note,
      })),
    })
      .then((reason) => {
        if (reason) setError(reason);
      })
      .catch((e) => setError((e && e.message) || "보고서를 만들지 못했습니다."))
      .finally(() => setReporting(false));
  };

  /*
    **화면 한가운데에 띄우려면 `document.body` 로 내보내야 한다**(2026-12-01).
    왼쪽 패널은 접고 펴는 데 `transform` 을 쓰는데, transform 이 걸린 요소는
    **그 안의 `position: fixed` 를 가두는 기준**이 된다(CSS 규격). 그래서 이 창이
    화면이 아니라 **폭 380px 짜리 패널 안에** 갇혀, 단지 세 개를 고르면 셋째 칸이
    잘려 보이지 않았다(실제 발생). 패널의 transform 을 없앨 수는 없으므로 창을 밖으로 낸다.
  */
  return createPortal(
    <div style={backdropStyle} role="dialog" aria-modal="true" aria-label="단지 비교">
      <div style={sheetStyle}>
        <div style={headStyle}>
          <div>
            <div style={titleStyle}>단지 비교</div>
            <div style={subStyle}>
              {items.length}개 단지 · 대표 평형 기준
              {loading ? " · 불러오는 중…" : ""}
            </div>
          </div>
          <div style={headButtonsStyle}>
            {/*
              **보고 있는 그대로 종이로 뽑는다**(2026-12-08). 여기서 견준 것을 그대로 들고
              나가려면 화면을 다시 띄우거나 단지마다 보고서를 한 장씩 뽑아야 했다.
            */}
            <button
              type="button"
              style={reporting ? reportBusyStyle : reportStyle}
              onClick={makeReport}
              disabled={reporting}
            >
              {reporting ? "만드는 중…" : "보고서로 뽑기"}
            </button>
            {/*
              **같은 보고서를 링크로 나눈다**(2026-12-30). 계정 없는 가족 · 친구도 링크 하나로 본다.
              보고서로 뽑기와 같은 단지 · 같은 순서다. 공유 표가 없으면 버튼을 그리지 않는다.
            */}
            {shareReady && (
              <ShareLinkButton
                items={shareItems}
                style={shareStyle}
                busyStyle={shareBusyStyle}
                onError={setError}
              />
            )}
            <button type="button" style={closeStyle} onClick={onClose} aria-label="닫기">
              ✕
            </button>
          </div>
        </div>

        {error && <div style={errorStyle}>{error}</div>}

        <div style={scrollStyle}>
          {summaryState !== "off" && (
            <div style={summaryBoxStyle} aria-live="polite">
              <div style={summaryHeadStyle}>
                <span style={summaryTitleStyle}>한눈에 보기</span>
                {summary ? (
                  <span style={summary.by === "llm" ? summaryBadgeAiStyle : summaryBadgeStyle}>
                    {summary.by === "llm" ? "AI가 다듬은 문장" : "표에서 뽑은 문장"}
                  </span>
                ) : null}
                {summaryState === "refining" ? (
                  <span style={summaryHintStyle}>AI가 문장을 다듬는 중…</span>
                ) : null}
                {summary && summary.facts.length > 0 ? (
                  <button
                    type="button"
                    style={summaryFactsButtonStyle}
                    onClick={() => setShowFacts((v) => !v)}
                    aria-expanded={showFacts}
                  >
                    {showFacts ? "근거 접기" : `근거 ${summary.facts.length}개`}
                  </button>
                ) : null}
              </div>
              <p style={summary ? summaryTextStyle : summaryWaitStyle}>
                {summary ? summary.text : "요약을 만드는 중…"}
              </p>
              {showFacts && summary ? (
                <ul style={summaryFactsStyle}>
                  {summary.facts.map((fact, i) => (
                    <li key={i}>{fact}</li>
                  ))}
                </ul>
              ) : null}
              {summary && summary.by === "llm" ? (
                <p style={summaryNoteStyle}>
                  이 서버에서 직접 돌리는 작은 언어 모델(Qwen3)이 표의 값만으로 쓴 문장입니다. 숫자와 단지 이름이
                  표와 같은지 검사했지만, 정할 때는 아래 표를 함께 보세요.
                </p>
              ) : null}
            </div>
          )}
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={headCellStyle}>항목</th>
                {rows.map((row) => (
                  <th key={row.item.apt_seq} style={nameCellStyle}>
                    {row.item.apt_nm || row.item.apt_seq}
                    <span style={nameSubStyle}>{row.item.umd_nm || ""}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <Row label="대표 평형" rows={rows} render={(r) => (r.pyeong ? `${r.pyeong}평` : "-")} />
              <Row
                label="평균 매매가"
                rows={rows}
                highlight={(r) => r.avgAmount === cheapest}
                render={(r) =>
                  r.tradeAvailable
                    ? r.avgAmount
                      ? formatManwon(r.avgAmount)
                      : "-"
                    : "매매 기록 없음"
                }
              />
              {/*
                내가 들은 호가(2026-12-16). **평균 매매가 바로 아래**에 둔다 — 실거래 평균은
                지나간 값이고 이것이 지금 부르는 값이라, 둘이 떨어져 있으면 견줄 수 없다.
                아무 단지에도 안 적었으면 줄을 그리지 않는다.
              */}
              {rows.some((r) => askingOf(r) != null) && (
                <Row
                  label="내가 들은 호가"
                  rows={rows}
                  highlight={(r) => {
                    const value = askingOf(r);
                    return bestAsking != null && value != null && value === bestAsking;
                  }}
                  render={(r) => {
                    const review = listingOf(r);
                    if (!review) return "-";
                    const more = listingsOf(r.review).filter((l) => Number(l.asking_price) > 0).length - 1;
                    const place = listingPlace(review);
                    /*
                      **평형이 다르면 그 사실을 적는다.** 한 단지에 24평·34평이 있어,
                      대표 평형과 다른 평형의 호가를 나란히 두면 싸 보이거나 비싸 보인다.
                    */
                    const pyeong = Number(review.asking_pyeong) || null;
                    const other = pyeong && r.pyeong && pyeong !== Number(r.pyeong);
                    return (
                      <span>
                        {formatManwon(Number(review.asking_price))}
                        {pyeong ? <span style={askingPyeongStyle}>{` ${pyeong}평`}</span> : null}
                        {other ? <span style={askingWarnStyle}> 대표 평형과 다름</span> : null}
                        {place || more > 0 ? (
                          <span style={askingPlaceStyle}>
                            {[place, more > 0 ? `매물 ${more}개 더` : ""].filter(Boolean).join(" · ")}
                          </span>
                        ) : null}
                      </span>
                    );
                  }}
                />
              )}
              {/*
                **호가가 그 단지 실거래보다 얼마나 높은지**(2026-12-16). 단지마다 평형이 달라
                호가끼리는 견주기 어려워도, "제 단지 실거래보다 몇 %" 는 단지를 가로질러
                나란히 볼 수 있다. 계산은 서버가 한다.
              */}
              {rows.some((r) => askingRef(listingOf(r))) && (
                <Row
                  label="호가 vs 실거래"
                  rows={rows}
                  render={(r) => {
                    const ref = askingRef(listingOf(r));
                    if (!ref) return "-";
                    return (
                      <span style={{ ...askingRefStyle, color: ASKING_TONE_COLOR[ref.tone] }} title={ref.detail}>
                        {ref.text}
                        {ref.detail ? <span style={askingRefDetailStyle}>{ref.detail}</span> : null}
                      </span>
                    );
                  }}
                />
              )}
              <Row
                label="전용 면적"
                rows={rows}
                render={(r) =>
                  r.area && r.area.area_min
                    ? r.area.area_max && r.area.area_max !== r.area.area_min
                      ? `${r.area.area_min}~${r.area.area_max}㎡`
                      : `${r.area.area_min}㎡`
                    : "-"
                }
              />
              <Row
                label="준공"
                rows={rows}
                highlight={(r) => r.buildYear === newest}
                render={(r) => (r.buildYear ? `${r.buildYear}년` : "-")}
              />
              <Row
                label="매매 거래"
                rows={rows}
                highlight={(r) => r.dealCount === busiest}
                render={(r) => (r.dealCount ? `${formatCount(r.dealCount)}건` : "없음")}
              />
              <Row
                label="전월세 거래"
                rows={rows}
                render={(r) =>
                  r.rentCount === null ? "-" : r.rentCount ? `${formatCount(r.rentCount)}건` : "없음"
                }
              />
              <Row
                label="기록 기간"
                rows={rows}
                render={(r) =>
                  r.detail && r.detail.first_ym
                    ? `${formatYmLong(r.detail.first_ym)} ~ ${formatYmLong(r.detail.last_ym)}`
                    : "-"
                }
              />
              <Row
                label="최근 거래가"
                rows={rows}
                render={(r) =>
                  r.area && r.area.last_amount
                    ? `${formatManwonShort(r.area.last_amount)} (${formatYmLong(r.area.last_ym)})`
                    : "-"
                }
              />
              {/*
                임장 점수(2026-12-01). **가격 바로 아래**에 둔다 — 이 창의 목적이
                "공공데이터(객관) 옆에 내가 가 보고 매긴 것(주관)" 을 나란히 놓는 것이다.
                아무도 안 매겼으면 줄 자체를 그리지 않는다(빈 줄이 늘어나면 표가 길어진다).
              */}
              {rows.some((r) => r.review) && (
                <>
                  <Row
                    label="내 평가"
                    rows={rows}
                    highlight={(r) =>
                      bestScore != null &&
                      r.review &&
                      r.review.score_avg != null &&
                      Number(r.review.score_avg) === bestScore
                    }
                    render={(r) =>
                      r.review && r.review.score_avg != null ? (
                        <span>
                          <Stars value={Math.round(Number(r.review.score_avg))} />{" "}
                          {Number(r.review.score_avg).toFixed(1)}
                        </span>
                      ) : (
                        "-"
                      )
                    }
                  />
                  {/*
                    **아무도 매기지 않은 항목은 줄을 그리지 않는다**(2026-12-02). 주차처럼
                    나중에 더한 항목은 컬럼이 없는 DB 에서 늘 비어 있어, 그대로 두면
                    "-" 만 늘어선 줄이 영영 남는다.
                  */}
                  {REVIEW_ITEMS.filter((item) =>
                    rows.some((r) => r.review && r.review[item.key])
                  ).map((item) => (
                    <Row
                      key={item.key}
                      label={item.label}
                      rows={rows}
                      render={(r) =>
                        r.review && r.review[item.key] ? <Stars value={Number(r.review[item.key])} /> : "-"
                      }
                    />
                  ))}
                  <Row
                    label="다녀온 날"
                    rows={rows}
                    render={(r) => (r.review && r.review.visit_date ? r.review.visit_date : "-")}
                  />
                  <Row
                    label="한 줄평"
                    rows={rows}
                    render={(r) => (r.review && r.review.remark ? r.review.remark : "-")}
                    wrap
                  />
                </>
              )}

              <Row
                label="내 메모"
                rows={rows}
                render={(r) => r.note || "-"}
                wrap
              />
            </tbody>
          </table>
        </div>

        <p style={noteStyle}>
          <b>평균 매매가</b>는 각 단지의 <b>대표 평형</b>(거래가 가장 많은 평형) 평균입니다 —
          단지 전체 평균은 평형이 섞여 비교할 수 없습니다. 평형이 다른 단지끼리는 숫자를 그대로
          비교하기 어렵다는 점을 염두에 두세요. 파란 칸은 그 줄에서 가장 좋은 값입니다.
        </p>
      </div>
    </div>,
    document.body
  );
}

function Row({ label, rows, render, highlight, wrap }) {
  return (
    <tr>
      <th style={rowHeadStyle}>{label}</th>
      {rows.map((row) => {
        const on = highlight ? highlight(row) : false;
        return (
          <td key={row.item.apt_seq} style={on ? cellBestStyle : wrap ? cellWrapStyle : cellStyle}>
            {render(row)}
          </td>
        );
      })}
    </tr>
  );
}

export default ComplexCompare;

const askingPyeongStyle = { fontSize: "0.78rem", color: colors.textFaint, fontWeight: 600 };
const askingWarnStyle = { fontSize: "0.72rem", color: colors.warn };
/* 어느 매물인지(동 · 층)와 다른 매물 수. 값 아래 한 줄로 작게 */
const askingPlaceStyle = { display: "block", fontSize: "0.7rem", color: colors.textFaint, fontWeight: 400 };
const askingRefStyle = { fontSize: "0.76rem", fontWeight: 600, lineHeight: 1.45 };
const askingRefDetailStyle = {
  display: "block",
  fontSize: "0.68rem",
  fontWeight: 400,
  color: colors.textFaint,
};

const backdropStyle = {
  position: "fixed",
  inset: 0,
  // 지도 위 모든 것(패널 5 · 검색 6 · 핀 설명)보다 위에 떠야 한다
  /*
    **헤더(1000)보다 위에 둔다**(2026-12-02). 폰에서는 창이 커져 화면 위쪽까지 올라오는데
    60 으로 두면 머리말과 닫기 단추가 헤더에 가려 **창을 닫을 수가 없다**(실제 발생).
    임장 창(1050)과 같은 층이다.
  */
  zIndex: 1050,
  background: "rgba(4, 9, 20, 0.62)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
};

const sheetStyle = {
  width: "min(60rem, 100%)",
  maxHeight: "90vh",
  display: "flex",
  flexDirection: "column",
  borderRadius: "14px",
  background: colors.shell,
  border: `1px solid ${colors.line}`,
  boxShadow: colors.shadow,
  overflow: "hidden",
  color: colors.text,
};

const headStyle = {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "1rem",
  padding: "0.9rem 1.1rem",
  borderBottom: `1px solid ${colors.line}`,
};

const titleStyle = { fontSize: "1rem", fontWeight: 700, color: colors.text };
const subStyle = { marginTop: "0.15rem", fontSize: "0.76rem", color: colors.textFaint };

const headButtonsStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  flexShrink: 0,
};

const reportStyle = {
  ...primaryButton,
  fontSize: "0.76rem",
  padding: "0.32rem 0.7rem",
  whiteSpace: "nowrap",
};

const reportBusyStyle = { ...reportStyle, opacity: 0.6, cursor: "default" };

// 꽉 찬 버튼은 한 화면에 하나다 — 공유는 테두리 버튼으로 둔다
const shareStyle = {
  ...ghostButton,
  fontSize: "0.76rem",
  padding: "0.32rem 0.7rem",
  whiteSpace: "nowrap",
};
const shareBusyStyle = { ...shareStyle, opacity: 0.6, cursor: "default" };

const closeStyle = {
  ...ghostButton,
  width: "1.9rem",
  height: "1.9rem",
  padding: 0,
  justifyContent: "center",
  flexShrink: 0,
};

const errorStyle = {
  margin: "0.7rem 1.1rem 0",
  padding: "0.5rem 0.7rem",
  borderRadius: "8px",
  background: colors.dangerSoft,
  border: `1px solid ${colors.dangerLine}`,
  color: colors.danger,
  fontSize: "0.8rem",
};

const scrollStyle = { overflow: "auto", padding: "0.4rem 1.1rem 0" };

/* 비교 요약(2026-12-28). 표 위에 서는 상자 — 표와 같은 면(raised)에 테두리만 둔다 */
const summaryBoxStyle = {
  margin: "0.5rem 0 0.6rem",
  padding: "0.7rem 0.85rem",
  borderRadius: "10px",
  background: colors.raised,
  border: `1px solid ${colors.line}`,
};

const summaryHeadStyle = {
  display: "flex",
  alignItems: "center",
  flexWrap: "wrap",
  gap: "0.4rem",
  marginBottom: "0.35rem",
};

const summaryTitleStyle = { fontSize: "0.8rem", fontWeight: 700, color: colors.text };

const summaryBadgeStyle = {
  fontSize: "0.68rem",
  fontWeight: 600,
  padding: "0.08rem 0.45rem",
  borderRadius: "999px",
  border: `1px solid ${colors.line}`,
  color: colors.textFaint,
};

const summaryBadgeAiStyle = {
  ...summaryBadgeStyle,
  border: `1px solid ${colors.accentBar}`,
  background: colors.accentSoft,
  color: colors.accent,
};

const summaryHintStyle = { fontSize: "0.7rem", color: colors.textFaint };

const summaryFactsButtonStyle = {
  ...ghostButton,
  marginLeft: "auto",
  fontSize: "0.7rem",
  padding: "0.15rem 0.5rem",
};

const summaryTextStyle = {
  margin: 0,
  fontSize: "0.85rem",
  lineHeight: 1.65,
  color: colors.textSoft,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
};

const summaryWaitStyle = { ...summaryTextStyle, color: colors.textFaint };

const summaryFactsStyle = {
  margin: "0.5rem 0 0",
  paddingLeft: "1.1rem",
  fontSize: "0.76rem",
  lineHeight: 1.6,
  color: colors.textFaint,
  wordBreak: "keep-all",
  overflowWrap: "anywhere",
};

const summaryNoteStyle = { margin: "0.45rem 0 0", fontSize: "0.68rem", lineHeight: 1.5, color: colors.textFaint };

const tableStyle = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "0.82rem",
  // 숫자는 자리폭이 같아야 위아래로 비교된다
  fontVariantNumeric: "tabular-nums",
};

const headCellStyle = {
  textAlign: "left",
  padding: "0.5rem 0.6rem",
  fontSize: "0.72rem",
  color: colors.textFaint,
  borderBottom: `1px solid ${colors.line}`,
  whiteSpace: "nowrap",
};

const nameCellStyle = {
  textAlign: "left",
  padding: "0.5rem 0.6rem",
  fontSize: "0.85rem",
  fontWeight: 700,
  color: colors.text,
  borderBottom: `1px solid ${colors.line}`,
  minWidth: "8rem",
};

const nameSubStyle = {
  display: "block",
  fontSize: "0.72rem",
  fontWeight: 400,
  color: colors.textFaint,
};

const rowHeadStyle = {
  textAlign: "left",
  padding: "0.5rem 0.6rem",
  fontSize: "0.76rem",
  fontWeight: 600,
  color: colors.textFaint,
  borderBottom: `1px solid ${colors.line}`,
  whiteSpace: "nowrap",
  background: colors.raised,
};

const cellStyle = {
  padding: "0.5rem 0.6rem",
  color: colors.textSoft,
  borderBottom: `1px solid ${colors.line}`,
  whiteSpace: "nowrap",
};

const cellWrapStyle = { ...cellStyle, whiteSpace: "normal", lineHeight: 1.5, color: colors.textFaint };

// 그 줄에서 가장 좋은 값. 어두운 바탕에서는 **밝은 글자 + 옅은 면**이 가장 잘 읽힌다.
const cellBestStyle = {
  ...cellStyle,
  background: colors.accentSoft,
  color: colors.accent,
  fontWeight: 700,
};

const noteStyle = { ...hint, margin: 0, padding: "0.8rem 1.1rem 1rem" };