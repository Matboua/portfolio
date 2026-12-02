import { useLayoutEffect, useId, useRef, type RefObject } from 'react';
import { useLanguage } from '../../hooks/useLanguage';
import './RobotCompanion.css';

interface RobotCompanionProps {
  heroRef: RefObject<HTMLElement | null>;
  landingRef: RefObject<HTMLDivElement | null>;
  inputRef: RefObject<HTMLInputElement | null>;
  inputShellRef: RefObject<HTMLDivElement | null>;
  routeKey: string;
  hash: string;
  openHome: () => void;
}

const motionPreference = '(prefers-reduced-motion: reduce)';
const mobileQuery = '(max-width: 639px)';
const headerClearance = 88;
const hopInterval = 6000;
const hopDuration = 1000;
const turnFrames = 48;
const atlasColumns = 7;
const turnKeyframes = Array.from({ length: turnFrames + 1 }, (_, index) => {
  const tile = index % turnFrames;
  const step = -100 / atlasColumns;
  return {
    transform: `translate(${tile % atlasColumns * step}%, ${Math.floor(tile / atlasColumns) * step}%)`,
    easing: 'steps(1, end)',
  };
});

type Point = { x: number; y: number };
type Sample = Point & { time: number };
type Phase = 'corner' | 'flying' | 'landed' | 'returning';

function centerOf(element: Element): Point {
  const bounds = element.getBoundingClientRect();
  return { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 };
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function interpolate(a: Point, b: Point, amount: number): Point {
  return { x: a.x + (b.x - a.x) * amount, y: a.y + (b.y - a.y) * amount };
}

function returnPosition(start: Point, lead: Point, end: Point, progress: number) {
  const approach = { x: end.x - 35, y: end.y - 46 };
  const first = interpolate(start, lead, progress);
  const middle = interpolate(lead, approach, progress);
  const last = interpolate(approach, end, progress);
  return interpolate(interpolate(first, middle, progress), interpolate(middle, last, progress), progress);
}

function tailPoints(samples: Sample[], maxLength: number): Point[] {
  const head = samples.at(-1);
  if (!head) return [];
  const points: Point[] = [head];
  let length = 0;
  for (let index = samples.length - 2; index >= 0; index--) {
    const next = samples[index];
    const previous = points.at(-1)!;
    const segment = distance(previous, next);
    if (segment < 0.25) continue;
    if (length + segment >= maxLength) {
      points.push(interpolate(previous, next, (maxLength - length) / segment));
      break;
    }
    length += segment;
    points.push(next);
  }
  return points;
}

function tailOutline(points: Point[]) {
  const edges = points.map((point, index) => {
    const before = points[Math.max(0, index - 1)];
    const after = points[Math.min(points.length - 1, index + 1)];
    const span = Math.max(0.01, distance(before, after));
    const radius = 1.15 * (1 - index / (points.length - 1));
    const normalX = (after.y - before.y) / span * radius;
    const normalY = (before.x - after.x) / span * radius;
    return [
      `${(point.x + normalX).toFixed(2)} ${(point.y + normalY).toFixed(2)}`,
      `${(point.x - normalX).toFixed(2)} ${(point.y - normalY).toFixed(2)}`,
    ];
  });
  return `M${edges.map(edge => edge[0]).join(' L')} L${edges.reverse().map(edge => edge[1]).join(' L')} Z`;
}

const RobotCompanion = ({ heroRef, landingRef, inputRef, inputShellRef, routeKey, hash, openHome }: RobotCompanionProps) => {
  const { t } = useLanguage();
  const gradientId = useId();
  const layerRef = useRef<HTMLDivElement>(null);
  const cornerRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hopRef = useRef<HTMLSpanElement>(null);
  const groundRef = useRef<HTMLSpanElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);
  const spriteRef = useRef<HTMLImageElement>(null);
  const pathRef = useRef<SVGPathElement>(null);
  const gradientRef = useRef<SVGLinearGradientElement>(null);
  const activateRef = useRef<() => void>(() => {});

  const pendingArrival = useRef(false);

  useLayoutEffect(() => {
    const layer = layerRef.current;
    const corner = cornerRef.current;
    const button = buttonRef.current;
    const head = hopRef.current;
    const ground = groundRef.current;
    const shadow = shadowRef.current;
    const sprite = spriteRef.current;
    const path = pathRef.current;
    const gradient = gradientRef.current;
    const hero = heroRef.current;
    const landing = landingRef.current;
    const input = inputRef.current;
    const inputShell = inputShellRef.current;
    if (!layer || !corner || !button || !head || !ground || !shadow || !sprite ||
      !path || !gradient) return;

    const reduceMotion = window.matchMedia(motionPreference);
    const mobile = window.matchMedia(mobileQuery);
    const touch = window.matchMedia('(pointer: coarse)');
    const visualViewport = window.visualViewport;
    let phase: Phase = 'corner';
    let frame = 0;
    let hopTimeout = 0;
    let headHop: Animation | undefined;
    let shadowHop: Animation | undefined;
    let spriteTurn: Animation | undefined;
    let inputGlow: Animation | undefined;
    let miniTurn: Animation | undefined;
    let deliberateFlight = false;
    let samples: Sample[] = [];
    let touchStartY: number | undefined;
    let lastScroll = window.scrollY;
    let ownedScroll = lastScroll;
    let viewportChangedAt = -Infinity;
    let scrollIntentAt = -Infinity;

    const viewportBottom = () => visualViewport
      ? visualViewport.offsetTop + visualViewport.height
      : window.innerHeight;

    const setPhase = (next: Phase) => {
      phase = next;
      button.dataset.phase = next;
    };

    const place = ({ x, y }: Point, lift = 0) => {
      button.style.setProperty('--robot-x', `${x}px`);
      button.style.setProperty('--robot-y', `${y}px`);
      button.style.setProperty('--robot-lift', `${lift}px`);
    };

    const settleShadow = ({ x, y }: Point) => {
      ground.style.setProperty('--robot-x', `${x}px`);
      ground.style.setProperty('--robot-y', `${y}px`);
      ground.dataset.airborne = 'false';
    };

    const paintTail = (point: Point, time: number, progress: number) => {
      samples = samples.filter(sample => time - sample.time <= 155);
      samples.push({ ...point, time });
      const points = tailPoints(samples, mobile.matches ? 57 : 104);
      if (points.length < 2) {
        path.setAttribute('d', '');
        return;
      }
      const tip = points.at(-1)!;
      gradient.setAttribute('x1', String(point.x));
      gradient.setAttribute('y1', String(point.y));
      gradient.setAttribute('x2', String(tip.x));
      gradient.setAttribute('y2', String(tip.y));
      path.setAttribute('d', tailOutline(points));
      path.style.opacity = String(Math.min(1, (1 - progress) * 5));
    };

    const clearTail = () => {
      samples = [];
      path.setAttribute('d', '');
    };

    const resetTurn = () => {
      headHop?.cancel();
      shadowHop?.cancel();
      spriteTurn?.cancel();
      delete button.dataset.hopping;
    };

    const stopHops = (finishTurn = false) => {
      clearTimeout(hopTimeout);
      headHop?.cancel();
      if (!finishTurn) resetTurn();
    };

    const restartShadowBob = () => {
      const bob = shadow.firstElementChild?.getAnimations()[0];
      if (bob) bob.currentTime = 0;
    };

    const scheduleHop = () => {
      if (reduceMotion.matches || (phase !== 'corner' && phase !== 'landed') || document.hidden) return;
      hopTimeout = window.setTimeout(() => {
        button.dataset.hopping = 'true';
        const timing = { duration: hopDuration, easing: 'linear' };
        headHop = head.animate([
          { transform: 'translateY(0)' },
          { transform: 'translateY(3px)', offset: 0.1, easing: 'ease-out' },
          { transform: 'translateY(-19px)', offset: 0.48, easing: 'ease-in' },
          { transform: 'translateY(1px)', offset: 0.91, easing: 'ease-out' },
          { transform: 'translateY(0)' },
        ], timing);
        shadowHop = shadow.animate([
          { opacity: 1, transform: 'scale(1)', filter: 'blur(0px)' },
          { opacity: 1, transform: 'scale(1.03)', filter: 'blur(0px)', offset: 0.1 },
          { opacity: .82, transform: 'scaleX(.84)', filter: 'blur(1px)', offset: 0.48 },
          { opacity: 1, transform: 'scale(1)', filter: 'blur(0px)' },
        ], timing);
        spriteTurn = sprite.animate(turnKeyframes, timing);
        void spriteTurn.finished.then(resetTurn, () => { /* The hop was cancelled. */ });
        scheduleHop();
      }, hopInterval);
    };

    const scrollPage = (top: number) => {
      window.scrollTo({ top, behavior: 'instant' });
      ownedScroll = window.scrollY;
    };

    const scrollDestination = () => {
      if (!landing || !inputShell) return window.scrollY;
      const target = landing.getBoundingClientRect();
      const bottom = inputShell.getBoundingClientRect().bottom;
      const viewport = viewportBottom();
      if (target.top >= headerClearance && bottom <= viewport - 12) return window.scrollY;
      const centeredTop = Math.max(headerClearance, (viewport - (bottom - target.top)) / 2);
      return Math.max(0, window.scrollY + Math.max(target.top - centeredTop, bottom - viewport + 16));
    };

    const focusInput = () => {
      if (!input || !inputShell) return;
      input.focus({ preventScroll: true });
      if (reduceMotion.matches) return;
      inputGlow?.cancel();
      miniTurn?.cancel();
      inputGlow = inputShell.animate([
        { boxShadow: '0 0 0 0px transparent, 0 0 0 0px transparent' },
        { boxShadow: '0 0 0 2px #438cecaa, 0 0 16px 4px var(--gradient-start)', offset: .34 },
        { boxShadow: '0 0 0 1px #8357e777, 0 0 10px 2px #8357e766', offset: .67 },
        { boxShadow: '0 0 0 0px transparent, 0 0 0 0px transparent' },
      ], { duration: 800, easing: 'ease-in-out' });
      const miniature = inputShell.querySelector('.robot-mini .robot-sprite');
      miniTurn = miniature?.animate(turnKeyframes, { duration: 900 });
      const start = document.timeline.currentTime;
      if (miniTurn && start !== null) {
        inputGlow.startTime = start;
        miniTurn.startTime = start;
      }
    };

    const finishArrival = (deliberate: boolean) => {
      if (!landing) return;
      clearTail();
      const target = centerOf(landing);
      place(target);
      setPhase('landed');
      settleShadow(target);
      restartShadowBob();
      if (deliberate) focusInput();
      scheduleHop();
    };

    const finishReturn = () => {
      clearTail();
      setPhase('corner');
      settleShadow(centerOf(corner));
      restartShadowBob();
      scheduleHop();
    };

    const beginTravel = (next: 'flying' | 'returning') => {
      cancelAnimationFrame(frame);
      const start = centerOf(button);
      const lift = centerOf(head).y - start.y;
      stopHops(true);
      place(start, lift);
      setPhase(next);
      ground.dataset.airborne = 'true';
      return { start, lift };
    };

    const returnToCorner = () => {
      if (phase !== 'landed' && phase !== 'flying') return;
      if (reduceMotion.matches) {
        cancelAnimationFrame(frame);
        stopHops();
        finishReturn();
        return;
      }

      const previous = samples.at(-2);
      const latest = samples.at(-1);
      const { start, lift } = beginTravel('returning');
      const velocityScale = previous && latest ? 65 / Math.max(12, latest.time - previous.time) : 0;
      const bubbleWidth = button.querySelector('.robot-hint')?.getBoundingClientRect().width ?? 0;
      const leftClearance = bubbleWidth + button.offsetWidth / 2 + 7;
      const lead = {
        x: Math.max(leftClearance, Math.min(window.innerWidth - 42, start.x + (latest && previous
          ? Math.max(-80, Math.min(80, (latest.x - previous.x) * velocityScale)) : 32))),
        y: Math.max(42, start.y + (latest && previous
          ? Math.max(-70, Math.min(70, (latest.y - previous.y) * velocityScale)) : 4)),
      };
      let started: number | undefined;
      const move = (time: number) => {
        started ??= time;
        const progress = Math.min(1, (time - started) / 580);
        const point = returnPosition(start, lead, centerOf(corner), 1 - (1 - progress) ** 2);
        const remainingLift = lift * Math.max(0, 1 - progress * 4);
        place(point, remainingLift);
        paintTail({ x: point.x, y: point.y + remainingLift }, time, progress);
        if (progress < 1) frame = requestAnimationFrame(move);
        else finishReturn();
      };
      frame = requestAnimationFrame(move);
    };

    const flyToChat = (deliberate: boolean) => {
      if (!landing || !input || !inputShell) return;
      deliberateFlight = deliberate;
      if (reduceMotion.matches) {
        stopHops();
        if (deliberate) scrollPage(scrollDestination());
        finishArrival(deliberate);
        return;
      }

      const { start, lift } = beginTravel('flying');
      // Focus within the tap event so mobile browsers can open their keyboard.
      if (deliberate && touch.matches) input.focus({ preventScroll: true });
      const startScroll = window.scrollY;
      const destination = deliberate ? scrollDestination() : startScroll;
      ownedScroll = startScroll;
      let started: number | undefined;

      const move = (time: number) => {
        started ??= time;
        const progress = Math.min(1, (time - started) / 820);
        const eased = progress * progress * (3 - 2 * progress);
        const composer = inputShell.getBoundingClientRect();
        const endScroll = deliberate
          ? destination + Math.max(0, composer.bottom + window.scrollY - destination - viewportBottom() + 14)
          : window.scrollY;
        const nextScroll = startScroll + (endScroll - startScroll) * eased;
        if (deliberate && Math.abs(nextScroll - window.scrollY) > 1) scrollPage(nextScroll);

        const end = centerOf(landing);
        if (deliberate && progress < 1) end.y += window.scrollY - endScroll;
        const point = interpolate(start, end, eased);
        const arc = Math.sin(Math.PI * eased);
        point.x += 25 * arc;
        point.y -= 52 * arc;
        const remainingLift = lift * Math.max(0, 1 - eased * 4);
        place(point, remainingLift);
        paintTail({ x: point.x, y: point.y + remainingLift }, time, progress);

        if (progress < 1) frame = requestAnimationFrame(move);
        else finishArrival(deliberate);
      };
      frame = requestAnimationFrame(move);
    };

    activateRef.current = () => {
      if (!landing || !inputShell) {
        pendingArrival.current = true;
        openHome();
        return;
      }
      if (phase === 'flying' && deliberateFlight) return;
      if (phase === 'landed') {
        focusInput();
        if (inputShell.getBoundingClientRect().bottom > viewportBottom() - 12) scrollPage(scrollDestination());
        return;
      }
      flyToChat(true);
    };

    const canDock = (wasDocked: boolean) => {
      if (!landing) return false;
      const bounds = landing.getBoundingClientRect();
      const top = (visualViewport?.offsetTop ?? 0) + (wasDocked ? 66 : 100);
      return bounds.top >= top && bounds.bottom <= viewportBottom() + (wasDocked ? 22 : 0);
    };

    const updatePlacement = () => {
      if (pendingArrival.current) return;
      if (phase === 'corner') settleShadow(centerOf(corner));
      if (!landing) return;
      if ((phase === 'corner' || phase === 'returning') && canDock(false)) {
        flyToChat(false);
      } else if ((phase === 'landed' || (phase === 'flying' && !deliberateFlight)) && !canDock(true)) {
        returnToCorner();
      } else if (phase === 'landed') {
        const point = centerOf(landing);
        place(point);
        settleShadow(point);
      }
    };

    const positionInViewport = () => {
      if (visualViewport) {
        const keyboardInset = Math.max(0, window.innerHeight - viewportBottom());
        layer.style.setProperty('--robot-viewport-inset', `${keyboardInset}px`);
      }
    };

    const updateViewport = () => {
      positionInViewport();
      if (visualViewport) {
        viewportChangedAt = performance.now();
        hero?.style.setProperty('--chat-viewport-height', `${visualViewport.height}px`);
        hero?.toggleAttribute('data-chat-compact', touch.matches && visualViewport.height < 480);
      }
      if (phase === 'landed' && inputShell && document.activeElement === input) {
        const overflow = inputShell.getBoundingClientRect().bottom - viewportBottom() + 12;
        if (overflow > 0) scrollPage(window.scrollY + overflow);
      }
      updatePlacement();
    };

    const onViewportScroll = () => {
      positionInViewport();
      if (lastScroll === window.scrollY) updatePlacement();
    };

    const onScroll = () => {
      const nextScroll = window.scrollY;
      const manual = Math.abs(nextScroll - ownedScroll) > .75;
      const browserAdjustingKeyboard = touch.matches && document.activeElement === input &&
        performance.now() - viewportChangedAt < 380 && scrollIntentAt < viewportChangedAt;
      if (manual && !browserAdjustingKeyboard && (
        phase === 'flying' && deliberateFlight && !(touch.matches && document.activeElement === input)
      )) returnToCorner();
      lastScroll = nextScroll;
      updatePlacement();
    };

    const scrollIntent = (delta: number) => {
      if (delta === 0) return;
      scrollIntentAt = performance.now();
      if (phase === 'flying' && deliberateFlight) returnToCorner();
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) scrollIntent(event.deltaY);
    };
    const onTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches.length === 1 ? event.touches[0].clientY : undefined;
    };
    const onTouchMove = (event: TouchEvent) => {
      if (touchStartY === undefined || event.touches.length !== 1) return;
      const delta = touchStartY - event.touches[0].clientY;
      if (Math.abs(delta) >= 8) scrollIntent(delta);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (event.target instanceof HTMLElement &&
        event.target.closest('input, textarea, select, [contenteditable]'))) return;
      if (event.key === 'PageDown' || event.key === 'ArrowDown' || event.key === 'End' ||
        (event.code === 'Space' && !(event.target instanceof HTMLButtonElement) && !event.shiftKey)) scrollIntent(1);
      if (event.key === 'PageUp' || event.key === 'ArrowUp' || event.key === 'Home') scrollIntent(-1);
    };

    const updateMotion = () => {
      stopHops();
      if (reduceMotion.matches) {
        inputGlow?.cancel();
        miniTurn?.cancel();
        cancelAnimationFrame(frame);
        if (phase === 'flying') {
          if (deliberateFlight) scrollPage(scrollDestination());
          finishArrival(deliberateFlight);
        } else if (phase === 'returning') {
          finishReturn();
        }
      } else {
        scheduleHop();
      }
    };

    if (hero && hash && !pendingArrival.current) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
      lastScroll = ownedScroll = window.scrollY;
    }

    const fromAnotherPage = Boolean(landing && pendingArrival.current);
    if (!fromAnotherPage && canDock(false)) {
      finishArrival(false);
    } else {
      setPhase('corner');
      settleShadow(centerOf(corner));
    }
    updateViewport();
    updateMotion();
    if (fromAnotherPage) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        pendingArrival.current = false;
        flyToChat(true);
      });
    }

    const observer = new ResizeObserver(updatePlacement);
    if (hero) observer.observe(hero);
    if (landing) observer.observe(landing);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', updateViewport);
    visualViewport?.addEventListener('resize', updateViewport);
    visualViewport?.addEventListener('scroll', onViewportScroll);
    document.addEventListener('visibilitychange', updateMotion);
    reduceMotion.addEventListener('change', updateMotion);

    return () => {
      activateRef.current = () => {};
      cancelAnimationFrame(frame);
      inputGlow?.cancel();
      miniTurn?.cancel();
      clearTail();
      stopHops();
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', updateViewport);
      visualViewport?.removeEventListener('resize', updateViewport);
      visualViewport?.removeEventListener('scroll', onViewportScroll);
      hero?.style.removeProperty('--chat-viewport-height');
      hero?.removeAttribute('data-chat-compact');
      document.removeEventListener('visibilitychange', updateMotion);
      reduceMotion.removeEventListener('change', updateMotion);
    };
  }, [heroRef, landingRef, inputRef, inputShellRef, routeKey, hash, openHome]);

  return (
    <div className="robot-layer" ref={layerRef}>
      <span className="robot-corner" ref={cornerRef} aria-hidden="true" />
      <svg className="robot-trail" aria-hidden="true">
        <defs>
          <linearGradient id={gradientId} ref={gradientRef} gradientUnits="userSpaceOnUse">
            <stop stopColor="#7052ef" stopOpacity=".92" />
            <stop offset="50%" stopColor="#5968ed" stopOpacity=".82" />
            <stop offset="100%" stopColor="#5298f5" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path ref={pathRef} fill={`url(#${gradientId})`} />
      </svg>
      <span className="robot-ground" ref={groundRef} aria-hidden="true">
        <span className="robot-shadow-motion" ref={shadowRef}><span className="robot-shadow" /></span>
      </span>
      <button
        type="button"
        className="robot-companion"
        ref={buttonRef}
        aria-label={t('Go to Oussama’s chat')}
        onClick={() => activateRef.current()}
      >
        <span className="robot-float" aria-hidden="true">
          <span className="robot-hop" ref={hopRef}>
            <span className="robot-hint">{t('Ask me!')}</span>
            <span className="robot-artwork">
              <img
                className="robot-sprite"
                ref={spriteRef}
                src="/images/robot-turn.webp"
                alt=""
                width="1344"
                height="1120"
                draggable={false}
              />
            </span>
          </span>
        </span>
      </button>
    </div>
  );
};

export default RobotCompanion;
