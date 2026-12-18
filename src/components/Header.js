import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import Dropdown from "./Dropdown";
import useIsPhone from "../useIsPhone";

/**
 * 헤더 — 지도 사이트(sj-lab-mapservice)의 `css/components/header.css` 와 같은 톤으로 맞췄다.
 * 딥 네이비 그라데이션, 로고 배지 + 서비스명 + 영문 캡션, 허브 링크, 네비 탭, 사용자 영역,
 * 그리고 화면 전환(지도 · 소개 · 저장소 · 문의) 탭까지 같은 구조다. 지도의 `data-page`
 * 버튼과 같은 역할이며, 매물 종류 탭과는 축이 달라 묶음을 따로 둔다.
 * 그리고 아래 가운데의 둥근 **접기 버튼**까지 같은 구조다.
 *
 * 지도는 CSS 파일을 쓰지만 이 저장소는 인라인 style 객체 컨벤션이라 값만 옮겼다.
 * 색·간격을 바꿀 때는 허브·지도·API 센터도 같은 톤을 공유하므로 함께 볼 것.
 *
 * 지도와 다른 점 하나: 지도는 헤더를 접을 때 본문을 위로 밀어 올린다(지도 캔버스가 화면
 * 전체를 쓰기 때문에 높이를 직접 계산해야 한다). 이 사이트는 그냥 스크롤하는 페이지라
 * **헤더 내용만 접고 접기 버튼만 남긴다** — 본문 높이를 계산할 필요가 없어 어긋날 일이 없다.
 */
function Header({
  propertyTypes,
  activeType,
  onSelectType,
  pages,
  activePage,
  onSelectPage,
  username,
  onLogout,
  hubUrl,
  // 접고 펴는 동안임을 바깥에 알린다 — 그동안 지도 칸의 크기를 묶어 둔다(아래 설명)
  onCollapseAnimating,
}) {
  /*
    **헤더가 폰에서 가로로 넘쳐 문서 폭을 794px 로 밀어냈다**(2026-12-02 실측: 화면은 390px
    인데 `scrollWidth` 가 794). 그래서 지도·패널만이 아니라 **화면 전체가 축소돼** 보였다.
    좁으면 글자를 줄이고 줄바꿈을 허용해 넘치지 않게 한다.
  */
  const isPhone = useIsPhone();
  const typeOptions = useMemo(
    () =>
      (propertyTypes || []).map((type) => ({
        value: type.id,
        label: type.available ? type.label : type.label + " (준비 중)",
        disabled: !type.available,
      })),
    [propertyTypes]
  );

  const [collapsed, setCollapsed] = useState(false);
  // 단추 화살표는 **누르자마자** 돌아간다(실제 접힘은 지도가 자리를 잡은 뒤 시작한다).
  // 둘을 같이 묶으면 누르고도 한동안 아무 반응이 없어 "안 눌렸나" 가 된다.
  const [willCollapse, setWillCollapse] = useState(false);

  /*
    **접고 펴는 것을 왼쪽 패널처럼 매끄럽게**(2026-12-02 사용자 지적: "덜그럭 띡띡 끊긴다").

    종전에는 두 가지가 동시에 튀었다.
    ① `maxHeight` 를 **200px 로 고정**해 두었는데 실제 높이는 69px(큰 화면)·115px(폰)이라,
       애니메이션 시간의 **앞 2/3 는 아무 변화가 없다가** 남은 구간에서 갑자기 줄었다.
    ② 헤더 자체의 `minHeight`(60px → 10px)에는 **전환이 없어** 그 순간 한 번 더 튀었다.

    그래서 **실제 높이를 재서** 그 값으로 줄이고, `minHeight` 도 같은 곡선·같은 시간으로
    함께 움직인다. 안쪽 칸(`contentInnerRef`)은 **접혀도 제 높이를 그대로 지니므로**
    언제 재도 같은 값이 나온다 — 바깥 칸만 깎기 때문이다.
  */
  const contentInnerRef = useRef(null);
  const [contentHeight, setContentHeight] = useState(null);
  // 움직이는 동안만 넘치는 것을 자른다 — 멈춰 있을 때 자르면 매물 선택 목록이 잘린다
  const [animating, setAnimating] = useState(false);

  useLayoutEffect(() => {
    const el = contentInnerRef.current;
    if (!el) {
      return undefined;
    }
    const measure = () => setContentHeight(el.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver !== "function") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // 전환이 끝나면 자르기를 푼다(목록이 헤더 밖으로 떠야 한다). 전환 이벤트가 오지
  // 않는 경우(움직임 줄이기 설정 등)를 대비해 시간으로도 한 번 푼다.
  useEffect(() => {
    if (!animating) {
      return undefined;
    }
    const timer = window.setTimeout(() => setAnimating(false), 520);
    return () => window.clearTimeout(timer);
  }, [animating, collapsed]);

  /*
    **움직이는 동안 지도 칸의 크기를 묶어 둔다**(2026-12-02).

    헤더 높이가 바뀌면 그 아래 지도 칸도 같이 바뀌고, OpenLayers 가 **매 프레임 지도를
    다시 그린다**. 그래서 접기가 28fps(최악 89ms)로 떨어져 "덜그럭" 거렸다 — 지도가 없는
    소개 화면에서는 같은 코드가 53fps 였다(실측).

    묶어 두면 지도는 시작과 끝에 **한 번씩만** 크기를 맞춘다 — 실측 13프레임 → 31프레임
    (16ms 간격, 왼쪽 패널과 같은 수준).
  */
  useEffect(() => {
    if (!onCollapseAnimating) {
      return undefined;
    }
    onCollapseAnimating(animating);
    return undefined;
  }, [animating, onCollapseAnimating]);

  const toggleCollapsed = () => {
    /*
      **지도 칸이 먼저 자리를 잡은 뒤에 움직이기 시작한다**(2026-12-02).

      움직임을 알리면 지도 칸이 한 번 커지고 OpenLayers 가 지도를 다시 그린다(실측 최악
      88ms). 이것이 애니메이션 **첫 프레임과 겹치면** 시작하자마자 1/4 쯤을 건너뛴 것처럼
      보인다. 그래서 알린 다음 두 프레임을 기다렸다가 접기 시작한다 — 그 사이에는 아직
      아무것도 움직이지 않으므로 끊김으로 보이지 않는다.
    */
    const next = !collapsed;
    setWillCollapse(next);
    setAnimating(true);
    if (typeof window.requestAnimationFrame !== "function") {
      setCollapsed(next);
      return;
    }
    /*
      고정 프레임 수로는 모자란다 — 지도 다시 그리기가 88ms 걸리고 그 뒤에도 몇 프레임
      더 바쁘다. **정상 프레임이 연달아 두 번** 와야 시작한다(지도가 없는 화면에서는
      바로 시작한다). 끝내 바빠도 20프레임(약 330ms) 뒤에는 시작해 멈춘 것처럼 보이지 않게 한다.
    */
    let last = window.performance.now();
    let tries = 0;
    let calm = 0;
    const step = () => {
      const now = window.performance.now();
      const gap = now - last;
      last = now;
      tries += 1;
      calm = tries > 1 && gap < 24 ? calm + 1 : 0;
      if (calm >= 2 || tries > 20) {
        setCollapsed(next);
        return;
      }
      window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  };
  const [isHubHovered, setIsHubHovered] = useState(false);
  const [isLogoutHovered, setIsLogoutHovered] = useState(false);
  const [isLogoHovered, setIsLogoHovered] = useState(false);
  const [hoveredPage, setHoveredPage] = useState(null);

  const getPageStyle = (page) => {
    if (page.id === activePage) {
      return {
        ...tabBaseStyle,
        background: "rgba(148, 178, 232, 0.22)",
        color: "#ffffff",
        fontWeight: 600,
      };
    }
    return {
      ...tabBaseStyle,
      background: hoveredPage === page.id ? "rgba(148, 178, 232, 0.14)" : "transparent",
      color: hoveredPage === page.id ? "#ffffff" : "rgba(226, 232, 240, 0.72)",
    };
  };

  /*
    **탭을 성격으로 나눠 그린다**(2026-11-25 사용자 요청).

    `feature` 는 실제로 쓰는 기능(지도 · 마이페이지), `info` 는 이 사이트를 설명하는
    포트폴리오 영역(소개 · 저장소 · 문의)이다. 둘을 **세로 구분선**으로 가르고, 계정
    영역(demo님 · 로그아웃) 앞에도 종전부터 있던 같은 선이 그대로 선다 —
    `기능 │ 설명 │ 계정` 세 덩어리다.

    **단추 생김새는 건드리지 않는다.** 설명 쪽도 똑같은 알약 묶음에 똑같은 탭이다 —
    글자를 줄이거나 작은 링크로 바꿨더니 "다른 것이 생겼나" 하고 더 헷갈렸다(되돌린 시도).
    달라지는 것은 **어느 칸에 있느냐**뿐이다.
  */
  const featurePages = pages.filter((page) => page.kind !== "info");
  const infoPages = pages.filter((page) => page.kind === "info");

  const renderTab = (page) => (
    <button
      key={page.id}
      type="button"
      style={getPageStyle(page)}
      onClick={() => onSelectPage(page.id)}
      onMouseEnter={() => setHoveredPage(page.id)}
      onMouseLeave={() => setHoveredPage(null)}
      onFocus={() => setHoveredPage(page.id)}
      onBlur={() => setHoveredPage(null)}
      aria-current={page.id === activePage ? "page" : undefined}
    >
      {page.label}
    </button>
  );

  return (
    <header style={collapsed ? { ...headerStyle, ...headerCollapsedStyle } : headerStyle}>
      {/*
        바깥 칸은 **높이만** 맡는다(깎고 늘리기). 안쪽 칸이 여백·줄 세우기를 맡으므로
        접혀도 안쪽 높이는 변하지 않고, 그래서 잴 값이 흔들리지 않는다.
      */}
      <div
        style={collapseShellStyle(collapsed, contentHeight, animating)}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && event.propertyName === "max-height") {
            setAnimating(false);
          }
        }}
      >
      <div
        ref={contentInnerRef}
        style={isPhone ? { ...contentStyle, ...contentPhoneStyle } : contentStyle}
      >
        {/* 로고: 배지 + 서비스명 + 영문 캡션 (지도의 .logo / .logo-mark / .logo-text) */}
        {/*
          **로고를 누르면 지도 화면으로 처음부터 다시 연다**(2026-11-25 사용자 요청).

          화면 상태(고른 단지·지역·기간·배경지도·펼친 팝업)를 하나씩 되돌리는 대신 **새로고침**
          한다 — 여느 사이트의 로고와 같은 "처음으로" 동작이고, 되돌릴 것을 빠뜨릴 일이 없다.
          주소에 화면 상태를 담지 않으므로(상태는 React 안에 있다) 다시 읽으면 기본값인
          지도 화면으로 돌아온다.

          `h1` 은 자리만 잡고 누를 수 있는 것은 안쪽 단추다 — 제목의 의미(h1)를 지키면서
          키보드 초점도 제대로 받는다(div 에 onClick 만 달면 탭으로 닿지 않는다).
        */}
        <h1 style={logoHeadingStyle}>
          <button
            type="button"
            style={isLogoHovered ? { ...logoStyle, ...logoHoverStyle } : logoStyle}
            onClick={() => window.location.reload()}
            onMouseEnter={() => setIsLogoHovered(true)}
            onMouseLeave={() => setIsLogoHovered(false)}
            onFocus={() => setIsLogoHovered(true)}
            onBlur={() => setIsLogoHovered(false)}
            title="지도 화면을 처음부터 다시 엽니다"
          >
            <span style={logoMarkStyle} aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path d="M4 20V9.5l8-5 8 5V20" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M9 20v-5h6v5" stroke="currentColor" strokeWidth="1.6" />
                <path d="M3 20h18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </span>
            <span style={logoTextStyle}>
              <span style={isPhone ? { ...logoTitleStyle, fontSize: "0.98rem" } : logoTitleStyle}>
                SJ 임장 노트
              </span>
              {/* 영문 캡션은 폰에서 뺀다 — 뜻을 더하지 않으면서 자리를 먹는다 */}
              {!isPhone && <span style={logoSubStyle}>Apartment Visit Notes</span>}
            </span>
          </button>
        </h1>

        <div style={isPhone ? { ...headerRightStyle, ...headerRightPhoneStyle } : headerRightStyle}>
          {/*
            **폰에서는 안쪽에 줄어들지 않는 줄을 하나 더 둔다**(2026-12-02). 바깥을 가로
            스크롤로 두어도 안의 것들이 **스스로 줄어들어** 글자가 서로 겹쳐 보였다
            ("매물 아파트" 위에 탭 이름이 겹쳐 찍혔다). 안쪽 줄이 제 폭을 지키면
            넘치는 만큼은 밀어서 본다.
          */}
          <div style={isPhone ? headerRightInnerPhoneStyle : headerRightInnerStyle}>
          <a
            href={hubUrl}
            title="sj-lab 허브로 이동"
            style={isHubHovered ? { ...hubLinkStyle, ...hubLinkHoverStyle } : hubLinkStyle}
            onMouseEnter={() => setIsHubHovered(true)}
            onMouseLeave={() => setIsHubHovered(false)}
            onFocus={() => setIsHubHovered(true)}
            onBlur={() => setIsHubHovered(false)}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 5h6v6H4zM14 5h6v6h-6zM4 13h6v6H4zM14 13h6v6h-6z"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinejoin="round"
              />
            </svg>
            <span>허브</span>
          </a>

          {/* 매물 종류는 **셀렉트 한 개**다(2026-10-28). 종전에는 탭 묶음이어서 바로 옆
              화면 전환 탭(지도 · 소개 · 저장소 · 문의)과 생김새가 같아, 축이 다른 두 묶음이
              한 줄에 늘어서 헷갈렸다(사용자 지적). 준비 안 된 종류는 고를 수 없게 두고
              라벨에 "(준비 중)"을 붙인다 — 목록에서 빼면 앞으로 무엇이 생기는지 알 수 없다. */}
          {activePage === "data" && (
            <Dropdown
              options={typeOptions}
              value={activeType}
              onChange={onSelectType}
              tone="dark"
              caption="매물"
              ariaLabel="매물 종류"
            />
          )}

          {/* 화면 전환 — 지도 사이트의 .nav-btn 묶음과 같은 역할. 매물 종류와 축이 달라
              묶음을 따로 둔다. 소개·문의에서는 매물 종류 탭을 감춘다.

              **실기능**(지도 · 마이페이지). 둘은 어떤 경우에도 떼어 놓지 말 것 —
              사이에 다른 것이 끼면 오히려 더 섞여 보인다(2026-11-25 되돌린 시도). */}
          <nav style={navStyle} aria-label="화면 전환">
            {featurePages.map(renderTab)}
          </nav>

          {/* **포트폴리오 설명**(소개 · 저장소 · 문의) — 계정 영역과 같은 모양의 세로선
              오른쪽에 선다. 묶음·단추 생김새는 위와 똑같다. */}
          {infoPages.length > 0 && (
            <div style={dividedGroupStyle}>
              <nav style={navStyle} aria-label="사이트 소개">
                {infoPages.map(renderTab)}
              </nav>
            </div>
          )}

          <div style={userBoxStyle}>
            {username && (
              <span style={userNameStyle}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true" style={userIconStyle}>
                  <circle cx="12" cy="8" r="4" stroke="currentColor" strokeWidth="1.8" />
                  <path
                    d="M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
                <strong style={userNameStrongStyle}>{username}</strong>님
                {window.SjLabAuth && window.SjLabAuth.isOrgAdmin && window.SjLabAuth.isOrgAdmin() ? (
                  <span style={roleAdminPillStyle}>관리자</span>
                ) : (
                  <span style={roleUserPillStyle}>일반계정</span>
                )}
              </span>
            )}
            <button
              type="button"
              style={isLogoutHovered ? { ...logoutButtonStyle, ...logoutButtonHoverStyle } : logoutButtonStyle}
              onClick={onLogout}
              onMouseEnter={() => setIsLogoutHovered(true)}
              onMouseLeave={() => setIsLogoutHovered(false)}
              onFocus={() => setIsLogoutHovered(true)}
              onBlur={() => setIsLogoutHovered(false)}
            >
              로그아웃
            </button>
          </div>
          </div>
        </div>
      </div>
      </div>

      {/* 접기 버튼 — 지도의 .header-toggle-btn 과 같은 위치(아래 가운데)·모양(둥근 버튼) */}
      <button
        type="button"
        style={toggleButtonStyle}
        onClick={toggleCollapsed}
        aria-expanded={!collapsed}
        title={collapsed ? "헤더 펼치기" : "헤더 접기"}
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 20 20"
          fill="none"
          style={{
            color: "#ffffff",
            transform: willCollapse ? "rotate(180deg)" : "none",
            transition: "transform 0.3s ease",
          }}
        >
          <path d="M5 12L10 7L15 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    </header>
  );
}

export default Header;

const headerStyle = {
  // 지도 사이트와 같은 딥 네이비 그라데이션
  background: "linear-gradient(120deg, #0b1424 0%, #142440 55%, #1b3159 100%)",
  color: "#ffffff",
  boxShadow: "0 1px 0 rgba(255, 255, 255, 0.06), 0 6px 18px rgba(8, 15, 30, 0.28)",
  borderBottom: "1px solid rgba(255, 255, 255, 0.1)",
  position: "sticky",
  top: 0,
  zIndex: 1000,
  minHeight: "60px",
  // **접힘 곡선·시간을 안쪽과 똑같이 맞춘다.** 종전에는 전환이 없어 60px → 10px 로
  // 한 번에 튀었고, 안쪽 내용이 줄어드는 것과 따로 놀아 "띡" 하고 끊겨 보였다.
  transition: "min-height 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
  boxSizing: "border-box",
  display: "flex",
  // 접히는 동안 안쪽 내용이 세로 가운데로 다시 맞춰지며 **위로 떠오르듯 미끄러지지**
  // 않게 위에 붙인다(가운데 정렬이면 높이가 줄 때 내용이 함께 움직여 어지럽다).
  alignItems: "stretch",
  flexDirection: "column",
  justifyContent: "center",
  // 매물 선택의 펼친 목록이 헤더 아래로 넘어가 떠야 한다(잘리면 보이지 않는다)
  overflow: "visible",
  transition: "min-height 0.3s cubic-bezier(0.4, 0, 0.2, 1)",
};

// 접었을 때: 내용만 감추고 접기 버튼이 걸릴 얇은 띠만 남긴다
const headerCollapsedStyle = { minHeight: "10px" };

const contentStyle = {
  padding: "0.8rem 2rem",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  gap: "1rem",
  width: "100%",
  boxSizing: "border-box",
};

/*
  **접고 펴는 것은 이 바깥 칸이 맡는다**(2026-12-02).

  - 높이는 **실제로 잰 값**으로 깎는다(`200px` 같은 어림값이면 앞 구간이 헛돈다).
  - 아직 재기 전(`height == null`)에는 전환 없이 그냥 보여 준다 — 첫 그림에서 깜박이지 않는다.
  - **멈춰 있을 때는 자르지 않는다**(2026-10-28 규칙). `overflow: hidden` 을 늘 걸어 두면
    매물 선택의 펼친 목록이 잘려 보이지 않고, 브라우저가 목록을 보이게 하려고 박스를
    스크롤해 헤더 내용이 위로 밀린다. 움직이는 동안에만 자른다.
*/
const collapseShellStyle = (collapsed, height, animating) => ({
  width: "100%",
  overflow: collapsed || animating ? "hidden" : "visible",
  maxHeight: collapsed ? "0px" : height == null ? "none" : height + "px",
  opacity: collapsed ? 0 : 1,
  pointerEvents: collapsed ? "none" : "auto",
  transition: "max-height 0.3s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.25s ease",
});

const logoHeadingStyle = { flexShrink: 0, margin: 0, display: "flex" };

const logoStyle = {
  flexShrink: 0,
  display: "flex",
  alignItems: "center",
  gap: "0.65rem",
  margin: 0,
  padding: "0.2rem 0.35rem",
  marginLeft: "-0.35rem",
  border: "1px solid transparent",
  borderRadius: "12px",
  background: "transparent",
  color: "inherit",
  font: "inherit",
  textAlign: "left",
  cursor: "pointer",
  transition: "background 0.18s ease, border-color 0.18s ease",
};

const logoHoverStyle = {
  background: "rgba(148, 178, 232, 0.12)",
  border: "1px solid rgba(148, 178, 232, 0.24)",
};

const logoMarkStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  width: "34px",
  height: "34px",
  borderRadius: "10px",
  color: "#ffffff",
  background: "linear-gradient(140deg, #2563eb 0%, #1d4ed8 100%)",
  boxShadow: "0 3px 10px rgba(37, 99, 235, 0.45)",
  flexShrink: 0,
};

const logoTextStyle = { display: "flex", flexDirection: "column", lineHeight: 1.15 };

const logoTitleStyle = { fontSize: "1.12rem", fontWeight: 600, letterSpacing: "-0.01em", color: "#f8fafc" };

const logoSubStyle = {
  fontSize: "0.66rem",
  fontWeight: 500,
  letterSpacing: "0.14em",
  textTransform: "uppercase",
  color: "rgba(226, 232, 240, 0.55)",
};

const headerRightStyle = { display: "flex", alignItems: "center", gap: "1rem", flexWrap: "wrap", justifyContent: "flex-end" };

/* 폰: 좌우 여백을 줄이고 줄바꿈을 허용한다(넘치면 문서 전체가 넓어진다) */
const contentPhoneStyle = {
  padding: "0.6rem 0.75rem",
  gap: "0.5rem",
  flexWrap: "wrap",
};

/*
  폰: **한 줄에 두고 가로로 밀어 본다**(2026-12-02). 줄바꿈을 허용했더니 헤더가 네 줄이 되어
  화면의 1/4 을 먹었다 — 지도를 보러 온 화면에서 머리가 그만큼 차지하면 안 된다.
  한 줄로 두고 넘치는 만큼 밀어 보게 하면 머리는 두 줄(로고 + 메뉴)로 끝난다.
*/
const headerRightPhoneStyle = {
  gap: "0.4rem",
  width: "100%",
  justifyContent: "flex-start",
  flexWrap: "nowrap",
  overflowX: "auto",
  /*
    **스크롤 막대를 숨긴다**(2026-12-03). 처음에는 단추에서 띄웠지만(2026-12-02), 머리말이
    얕아서 막대를 어디에 두든 아래 선과 가까워 겹쳐 보인다 — 지도·API 센터에서 같은 지적을
    받고 세 곳 모두 **지우는 쪽**으로 맞췄다.

    대신 오른쪽 끝을 **흐리게** 해 "옆으로 더 있다" 를 알린다. 손가락으로 미는 것은 막대가
    없어도 된다.
  */
  scrollbarWidth: "none",
  msOverflowStyle: "none",
  WebkitMaskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent 100%)",
  maskImage: "linear-gradient(to right, #000 calc(100% - 28px), transparent 100%)",
  // 묶음이 줄어들 수 있어야 한다 — 안 그러면 안쪽 글자가 밀어내 다시 넘친다
  minWidth: 0,
};

/*
  안쪽 줄은 **늘 flex 여야 한다.** 스타일을 주지 않으면 그냥 블록이 되어 큰 화면에서
  메뉴가 세로로 네 줄 쌓인다(2026-12-02 실제 발생) — 줄 세우기는 이제 이 안쪽이 맡는다.
*/
const headerRightInnerStyle = {
  display: "flex",
  alignItems: "center",
  gap: "1rem",
  flexWrap: "wrap",
  justifyContent: "flex-end",
};

/* 폰: 안쪽 줄은 제 폭을 지킨다(바깥이 밀어서 보여 준다) */
const headerRightInnerPhoneStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.4rem",
  flexShrink: 0,
  width: "max-content",
};

const navStyle = {
  flexShrink: 0,
  display: "flex",
  gap: "0.15rem",
  background: "rgba(148, 178, 232, 0.1)",
  padding: "0.22rem",
  borderRadius: "12px",
  border: "1px solid rgba(148, 178, 232, 0.16)",
};

/**
 * 덩어리를 가르는 세로선 — 계정 영역이 처음부터 쓰던 모양 그대로다.
 *
 * <p>헤더 오른쪽은 `기능 │ 설명 │ 계정` 세 덩어리이고, 두 선이 **같은 굵기·같은 색·같은 여백**
 * 이어야 "성격이 바뀌는 자리" 로 읽힌다. 그래서 값을 한 곳에 두고 양쪽이 나눠 쓴다 —
 * 한쪽만 고치면 선이 짝이 맞지 않는다.
 */
const groupDividerStyle = {
  paddingLeft: "1.25rem",
  borderLeft: "1px solid rgba(148, 178, 232, 0.2)",
};

// 설명 탭 묶음을 감싸는 칸 — 선을 긋는 것 말고는 하는 일이 없다
const dividedGroupStyle = { display: "flex", alignItems: "center", ...groupDividerStyle };

const tabBaseStyle = {
  border: "none",
  padding: "0.42rem 1.05rem",
  borderRadius: "9px",
  cursor: "pointer",
  fontSize: "0.85rem",
  fontWeight: 500,
  whiteSpace: "nowrap",
  position: "relative",
  transition: "background 0.18s ease, color 0.18s ease",
};

const userBoxStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.6rem",
  ...groupDividerStyle,
};

const userNameStyle = {
  display: "flex",
  alignItems: "center",
  gap: "0.35rem",
  fontSize: "0.82rem",
  color: "rgba(226, 232, 240, 0.7)",
  whiteSpace: "nowrap",
};

const userNameStrongStyle = {
  fontWeight: 600,
  color: "#f8fafc",
  maxWidth: "140px",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const userIconStyle = { flexShrink: 0, color: "rgba(148, 178, 232, 0.9)" };

const hubLinkStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: "0.35rem",
  padding: "0.38rem 0.8rem",
  borderRadius: "999px",
  border: "1px solid rgba(148, 178, 232, 0.28)",
  color: "rgba(226, 232, 240, 0.82)",
  fontSize: "0.78rem",
  fontWeight: 500,
  letterSpacing: "0.02em",
  textDecoration: "none",
  whiteSpace: "nowrap",
  transition: "background 0.18s ease, color 0.18s ease, border-color 0.18s ease",
};

const hubLinkHoverStyle = {
  background: "rgba(255, 255, 255, 0.1)",
  border: "1px solid rgba(148, 178, 232, 0.5)",
  color: "#ffffff",
};

const logoutButtonStyle = {
  padding: "0.4rem 0.95rem",
  borderRadius: "999px",
  border: "1px solid rgba(255, 255, 255, 0.2)",
  background: "rgba(255, 255, 255, 0.08)",
  color: "rgba(226, 232, 240, 0.85)",
  fontSize: "0.78rem",
  fontWeight: 500,
  letterSpacing: "0.03em",
  cursor: "pointer",
  whiteSpace: "nowrap",
  transition: "background 0.18s ease, color 0.18s ease",
};

const logoutButtonHoverStyle = { background: "rgba(255, 255, 255, 0.16)", color: "#ffffff" };

const toggleButtonStyle = {
  position: "absolute",
  bottom: "-12px",
  left: "50%",
  transform: "translateX(-50%)",
  background: "linear-gradient(135deg, rgb(30, 41, 59), rgb(51, 65, 85))",
  border: "2px solid rgba(255, 255, 255, 0.2)",
  borderRadius: "50%",
  width: "32px",
  height: "32px",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  zIndex: 1001,
  boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)",
  padding: 0,
};

// 아이디 옆 "관리자 / 일반계정" 표시(2026-12-18 사용자 요청). 다섯 사이트가 같은 모양이다
// (관리자 페이지 sj-lab-admin-web 의 Header.js 와 지도 css/components/header.css 의 .role-pill).
const roleAdminPillStyle = {
  marginLeft: "0.2rem",
  padding: "0.12rem 0.45rem",
  borderRadius: "999px",
  background: "rgba(99, 102, 241, 0.26)",
  border: "1px solid rgba(165, 180, 252, 0.4)",
  color: "#c7d2fe",
  fontSize: "0.68rem",
  fontWeight: 600,
  whiteSpace: "nowrap",
  flexShrink: 0,
};

const roleUserPillStyle = {
  ...roleAdminPillStyle,
  // 회청색이 헤더 바탕에 묻혀 안 보였다(2026-12-18 사용자 지적) — 밝은 청록으로 바꿨다. 다섯 사이트 같은 값.
  background: "rgba(45, 212, 191, 0.24)",
  border: "1px solid rgba(94, 234, 212, 0.6)",
  color: "#ccfbf1",
};
