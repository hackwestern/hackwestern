import localFont from "next/font/local";
import Image from "next/image";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { getHorse, type Realm } from "~/constants/realms";
import { hourLabel, ordinal } from "~/components/internals/wrapped-hacker-data";
import { formatEventTime } from "~/lib/date";
import { mostScansDay, type SlideData } from "~/lib/wrapped";

const dmMono = localFont({
  src: [
    {
      path: "../../../public/shared/fonts/dmMono/DMMono-Regular.woff2",
      weight: "400",
    },
    {
      path: "../../../public/shared/fonts/dmMono/DMMono-Medium.woff2",
      weight: "500",
    },
  ],
  display: "swap",
});

/**
 * One wrapped slide at its Figma size, scaled down to fit narrower screens.
 * The slides are collages of rotated notes, so they keep fixed positions.
 */
export function WrappedFrame({
  width,
  height,
  maxWidth = width,
  className,
  children,
}: {
  width: number;
  /** Omit to fit the content's height. */
  height?: number;
  /** Widest it is shown; smaller than `width` scales the whole frame down. */
  maxWidth?: number;
  className: string;
  children: ReactNode;
}) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [contentHeight, setContentHeight] = useState(0);
  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    setScale(Math.min(1, el.clientWidth / width));
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setScale(Math.min(1, entry.contentRect.width / width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);

  useLayoutEffect(() => {
    const el = inner.current;
    if (height !== undefined || !el) return;
    setContentHeight(el.offsetHeight);
    const observer = new ResizeObserver(() =>
      setContentHeight(el.offsetHeight),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [height]);

  return (
    <div
      ref={outer}
      className="mx-auto w-full"
      // Whole pixels, or a picture of the slide gets a light line at its edge.
      style={{
        maxWidth,
        height: Math.floor((height ?? contentHeight) * scale),
      }}
    >
      <div
        ref={inner}
        className={`pointer-events-none relative origin-top-left select-none overflow-hidden ${dmMono.className} ${className}`}
        style={{ width, height, transform: `scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  );
}

/** Places a child by its center point (Figma bounding box center), rotated. */
export function Spot({
  x,
  y,
  rotate = 0,
  scale = 1,
  className = "",
  style,
  children,
}: {
  x: number;
  y: number;
  rotate?: number;
  scale?: number;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  return (
    <div
      className={`absolute ${className}`}
      style={{
        left: x,
        top: y,
        transform: `translate(-50%, -50%) rotate(${rotate}deg) scale(${scale})`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** The sticky note with the ASCII horse, used on several slides. */
export function AsciiHorseNote({
  color,
  fontSize,
  padding,
  size,
}: {
  color: string;
  fontSize: number;
  padding: number;
  size?: { width: number; height: number };
}) {
  return (
    <div
      className="flex items-center justify-center"
      style={{ backgroundColor: color, padding, ...size }}
    >
      <pre
        className="m-0 whitespace-pre font-medium leading-normal text-black"
        style={{ fontSize, letterSpacing: fontSize * -0.02 }}
      >
        {"            .'' \n  ._.-.___.' ("}
        <span className="text-[#7146ff]">`</span>
        {
          "\\ \n //(        ( `' \n'/ )\\ ).__. )  \n' <' `\\ ._/'\\ \n   `   \\     \\ "
        }
      </pre>
    </div>
  );
}

/** `word` with an "s" unless `n` is 1; pass `plural` for other forms. */
const plural = (n: number | null, word: string, many = `${word}s`) =>
  n === 1 ? word : many;

/** Toronto time like "8:00 PM". */
export const eventTime = (d: Date) =>
  formatEventTime(d, { hour: "numeric", minute: "2-digit" });

export const EMAIL_WIDTH = 563;
export const PORTAL_WIDTH = 393;

/** "email" is the slide set sent by email; "portal" is the live portal on every device. */
export type WrappedView = "portal" | "email";
const ViewContext = createContext<WrappedView>("portal");

function Views({ portal, email }: { portal: ReactNode; email: ReactNode }) {
  return useContext(ViewContext) === "email" ? email : portal;
}

const introText = (firstName: string | null) =>
  `Hey ${firstName?.trim() ? firstName.trim() : "hacker"},\n\nThank you for being part of Hack Western! We hope you left with something new, whether that’s a project, a skill, or a friend. \n\nWe’ll see you on our next adventure!`;

function IntroNote({
  fontSize,
  firstName,
}: {
  fontSize: number;
  firstName: string | null;
}) {
  return (
    <div
      className="relative w-[329px] whitespace-pre-wrap bg-[#add6f7] px-[15px] pb-[25px] pt-[15px] text-[#1c4767]"
      style={{ fontSize, letterSpacing: fontSize * -0.02 }}
    >
      {introText(firstName)}
      <Image
        src="/wrapped/note-fold.svg"
        alt=""
        width={42}
        height={20}
        className="absolute bottom-0 right-0"
      />
    </div>
  );
}

function HorseSticker({ height }: { height: number }) {
  return (
    <Image
      src="/shared/horse.svg"
      alt=""
      width={62}
      height={91}
      className="w-auto"
      style={{ height }}
    />
  );
}

export function WrappedIntro({ firstName }: { firstName: string | null }) {
  return (
    <Views
      email={
        <WrappedFrame width={EMAIL_WIDTH} height={486} className="bg-[#394a26]">
          <p className="absolute left-[104.5px] top-[63px] m-0 text-[40px] font-medium uppercase leading-[40px] tracking-[-0.8px] text-[#c5bbf0]">
            Hack western,
            <br />
            Wrapped
          </p>
          <p className="absolute left-[106.5px] top-[151px] m-0 w-[299px] text-[11px] uppercase tracking-[-0.22px] text-[#add6f7]">
            Thank you For a weekend of memories!
          </p>
          <Spot x={221.72} y={316.48} rotate={7.04}>
            <IntroNote fontSize={14} firstName={firstName} />
          </Spot>
          <Spot x={387.51} y={231.74} rotate={-5.79}>
            <AsciiHorseNote color="#aabf42" fontSize={5.458} padding={15} />
          </Spot>
          <Spot x={451} y={369.02} rotate={-6.32}>
            <HorseSticker height={90.7} />
          </Spot>
        </WrappedFrame>
      }
      portal={
        <WrappedFrame
          width={PORTAL_WIDTH}
          height={852}
          className="bg-[#394a26]"
        >
          <p className="absolute left-[45px] top-[213px] m-0 text-[40px] font-medium uppercase leading-[40px] tracking-[-0.8px] text-[#c5bbf0]">
            Hack western,
            <br />
            Wrapped
          </p>
          <p className="absolute left-[47px] top-[301px] m-0 w-[299px] text-[11px] uppercase tracking-[-0.22px] text-[#add6f7]">
            Thank you For a weekend of memories!
          </p>
          {/* Pinned by its top edge so a longer message grows downward. */}
          <div
            className="absolute left-[208px] top-[419px] origin-top"
            style={{ transform: "translateX(-50%) rotate(7.04deg)" }}
          >
            <IntroNote fontSize={14} firstName={firstName} />
          </div>
          <Spot x={273.42} y={399.06} rotate={-5.79}>
            <AsciiHorseNote color="#aabf42" fontSize={5.458} padding={15} />
          </Spot>
          <Spot x={132.07} y={690.69} rotate={-9.35}>
            <HorseSticker height={113.76} />
          </Spot>
        </WrappedFrame>
      }
    />
  );
}

function CheckInStipple({ top }: { top: number }) {
  return (
    <Image
      src="/wrapped/checkin-stipple.svg"
      alt=""
      width={563}
      height={338}
      className="absolute left-0 max-w-none"
      style={{ top }}
    />
  );
}

export function WrappedCheckIn({
  signedInAt,
  order,
}: {
  signedInAt: Date;
  order: number;
}) {
  const orderText = <>you were the {ordinal(order)} hacker!</>;
  return (
    <Views
      email={
        <WrappedFrame width={EMAIL_WIDTH} height={486} className="bg-[#28201c]">
          <CheckInStipple top={148} />
          <div className="absolute left-[210.5px] top-[53px] flex w-[299px] flex-col gap-[12px] text-right uppercase text-[#add6f7]">
            <p className="m-0 text-[16px] tracking-[-0.32px]">
              You checked in at
            </p>
            <p className="m-0 text-[64px] font-medium tracking-[-1.28px]">
              {eventTime(signedInAt)}
            </p>
            <p className="m-0 text-[16px] tracking-[-0.32px]">{orderText}</p>
          </div>
        </WrappedFrame>
      }
      portal={
        <WrappedFrame
          width={PORTAL_WIDTH}
          height={852}
          className="bg-[#28201c]"
        >
          <CheckInStipple top={521} />
          <div className="absolute left-[47px] top-[183px] flex w-[299px] flex-col gap-[19px] text-center uppercase text-[#add6f7]">
            <p className="m-0 text-[16px] tracking-[-0.32px]">
              You checked in at
            </p>
            <p className="m-0 whitespace-nowrap text-[64px] font-medium tracking-[-1.28px]">
              {eventTime(signedInAt)}
            </p>
          </div>
          <p className="absolute left-[47px] top-[352px] m-0 w-[299px] text-center text-[16px] uppercase tracking-[-0.32px] text-[#add6f7]">
            {orderText}
          </p>
        </WrappedFrame>
      }
    />
  );
}

const NOTE = "h-[128.445px] w-[126.66px] overflow-hidden font-medium";

function fitFont(text: string, width: number, max: number, lines: number) {
  const fontSize = Math.min(
    max,
    (width * lines * 0.85) / (Math.max(text.length, 1) * 0.58),
  );
  return { fontSize, letterSpacing: fontSize * -0.02 };
}

/** Project name font: two lines like Figma, more only if a long name needs it. */
const titleFont = (name: string, width: number) =>
  [2, 3, 4]
    .map((lines) => fitFont(name, width, Math.min(32, 74 / 1.1 / lines), lines))
    .reduce((a, b) => (b.fontSize > a.fontSize ? b : a));

/** The largest font, up to `max`, at which every track fits on its note. */
function tracksFont(tracks: string[], max: number) {
  const [width, height] = [84, 104];
  let fontSize = max;
  const lines = () =>
    tracks.reduce(
      // Words wrap early, so count a little less than the full width.
      (sum, t) => sum + Math.ceil((t.length * 0.58 * fontSize) / (width * 0.8)),
      1,
    );
  while (fontSize > 6 && lines() * fontSize * 1.5 > height) fontSize -= 0.5;
  return { fontSize, letterSpacing: fontSize * -0.02 };
}

type At = [x: number, y: number, rotate: number];

// Note rotations, from Figma.
const ROTATE = {
  tracks: 3.38,
  commits: -6.22,
  rank: 6.77,
  peakHour: 12.02,
  histogram: -12.96,
  techStack: 4.5,
};

const PROJECT_LAYOUT: Record<
  "email" | "portal",
  {
    width: number;
    height: number;
    titleTop: number;
  }
> = {
  email: {
    width: EMAIL_WIDTH,
    height: 486,
    titleTop: 43,
  },
  portal: {
    width: PORTAL_WIDTH,
    height: 852,
    // Below the portal's Share and close buttons.
    titleTop: 64,
  },
};

/**
 * Note centers for however many notes are shown: even rows, no gaps. A few
 * notes are drawn bigger, so the slide never looks empty.
 */
function noteSpots(count: number, width: number) {
  const email = width === EMAIL_WIDTH;
  const scale = [1, 1.9, email ? 1.5 : 1.7, 1.2][count] ?? 1;
  const perRow = email ? (count === 4 ? 2 : 3) : count < 3 ? 1 : 2;
  const [gapX, gapY] = email
    ? [count === 2 ? 240 : 175, 155]
    : [173, count === 2 ? 275 : 180];
  const rows = Math.ceil(count / perRow);
  const middle = email ? 295 : 440;
  const spots = Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / perRow);
    const inRow = Math.min(perRow, count - row * perRow);
    return [
      width / 2 + ((i % perRow) - (inRow - 1) / 2) * gapX,
      middle + (row - (rows - 1) / 2) * gapY,
    ] as const;
  });
  return { spots, scale };
}

type ProjectProps = NonNullable<SlideData["project"]>;

function ProjectSlide({
  layout: l,
  name,
  tracks,
  techStack,
  teamCommits,
  mine,
}: ProjectProps & { layout: (typeof PROJECT_LAYOUT)["email"] }) {
  const peak = Math.max(1, ...(mine?.hourHistogram ?? []));
  // Only the notes we have data for.
  const has = {
    tracks: tracks.length > 0,
    rank: mine?.rank != null,
    commits: teamCommits !== null,
    peakHour: mine?.peakHour != null,
    histogram: mine !== null,
    // Every Devpost project lists these, so no slide is empty.
    techStack: techStack.length > 0,
  };
  type Note = keyof typeof has;
  const shown = (Object.keys(has) as Note[]).filter((n) => has[n]);
  const { spots, scale } = noteSpots(shown.length, l.width);
  const at = (note: Note) => {
    const [x, y] = spots[shown.indexOf(note)] ?? [0, 0];
    return { x, y, rotate: ROTATE[note], scale };
  };
  const titleLeft = (l.width - 299) / 2;
  return (
    <WrappedFrame width={l.width} height={l.height} className="bg-[#d26d97]">
      <p
        className="absolute m-0 w-[299px] text-center text-[16px] uppercase tracking-[-0.32px] text-[#3d0c22]"
        style={{ left: titleLeft, top: l.titleTop }}
      >
        Your project
      </p>
      <p
        className="absolute left-[30px] m-0 text-center font-medium uppercase leading-[1.1] text-[#3d0c22] [overflow-wrap:anywhere]"
        style={{
          width: l.width - 60,
          top: l.titleTop + 21,
          ...titleFont(name, l.width - 60),
        }}
      >
        {name}
      </p>

      {mine && (
        <Spot {...at("histogram")}>
          <div className="flex h-[109.182px] w-[173.297px] items-center justify-center bg-[#42613a]">
            <div className="flex h-[93.757px] w-[152.278px] flex-col bg-white px-[8px] pb-[6px] pt-[8px]">
              <div className="flex flex-1 items-end gap-[1px]">
                {mine.hourHistogram.map((n, hour) => (
                  <div
                    key={hour}
                    className="flex-1 bg-[#ca447c]"
                    style={{ height: `${(100 * n) / peak}%` }}
                  />
                ))}
              </div>
              {/* Each label starts under the bar for its hour. */}
              <div className="grid grid-cols-4 border-0 border-t border-solid border-[#ca447c] pt-[2px] text-[8px] font-medium leading-none tracking-[-0.16px] text-[#5e1536]">
                {[0, 6, 12, 18].map((hour) => (
                  <span key={hour}>{hourLabel(hour)}</span>
                ))}
              </div>
              <p className="m-0 mt-[4px] text-[9.5px] font-medium tracking-[-0.19px] text-[#5e1536]">
                your commits by hour
              </p>
            </div>
          </div>
        </Spot>
      )}

      {has.techStack && (
        <Spot {...at("techStack")}>
          <div
            className={`${NOTE} flex flex-col bg-[#f5fad1] px-[12px] pt-[12px] text-[12px] leading-[17px] tracking-[-0.24px] text-[#394a26]`}
          >
            <p className="m-0 mb-[4px]">built with</p>
            {/* Five lines fit: everything, or four and how many are left. */}
            {techStack.slice(0, techStack.length > 5 ? 4 : 5).map((t) => (
              <p key={t} className="m-0 truncate">
                {t}
              </p>
            ))}
            {techStack.length > 5 && (
              <p className="m-0">+{techStack.length - 4} more</p>
            )}
          </div>
        </Spot>
      )}

      {has.tracks && (
        <Spot {...at("tracks")}>
          <div
            className={`${NOTE} bg-[#add6f7] p-[11.89px] leading-normal text-[#263b54]`}
            style={tracksFont(tracks, 12.679)}
          >
            <p className="m-0">your tracks</p>
            <ul className="m-0 list-disc ps-[19px]">
              {tracks.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        </Spot>
      )}

      {has.commits && (
        <Spot {...at("commits")}>
          <div
            className={`${NOTE} flex flex-col bg-[#cad953] px-[12px] pt-[12px] text-[#263b54]`}
          >
            {mine && (
              <>
                <p className="m-0 whitespace-nowrap text-[12px] tracking-[-0.24px]">
                  your commits
                </p>
                <p className="m-0 mb-[10px] mt-[3px] text-[29.125px] leading-none">
                  {mine.commits}
                </p>
              </>
            )}
            <p className="m-0 whitespace-nowrap text-[12px] tracking-[-0.24px]">
              team commits
            </p>
            <p className="m-0 mt-[3px] text-[29.125px] leading-none">
              {teamCommits}
            </p>
          </div>
        </Spot>
      )}

      {mine?.peakHour != null && (
        <Spot {...at("peakHour")}>
          <div
            className={`${NOTE} flex flex-col bg-[#b6a7f5] px-[12px] pt-[14px] text-[12.5px] tracking-[-0.25px] text-[#5e1536]`}
          >
            <p className="m-0">you committed the most at</p>
            <p className="m-0 text-[39.089px] tracking-normal">
              {hourLabel(mine.peakHour)}
            </p>
          </div>
        </Spot>
      )}

      {mine?.rank != null && (
        <Spot {...at("rank")}>
          <div
            className={`${NOTE} bg-[#602b00] px-[12px] pt-[12px] text-[12.5px] tracking-[-0.25px] text-[#ffc48a]`}
          >
            <p className="m-0">you ranked</p>
            <p className="m-0 my-[7px] text-[39.089px] leading-none tracking-normal">
              #{mine.rank}
            </p>
            <p className="m-0">on your team for commits</p>
          </div>
        </Spot>
      )}
    </WrappedFrame>
  );
}

export function WrappedProject(props: ProjectProps) {
  return (
    <Views
      email={<ProjectSlide layout={PROJECT_LAYOUT.email} {...props} />}
      portal={<ProjectSlide layout={PROJECT_LAYOUT.portal} {...props} />}
    />
  );
}

/**
 * The first events, up to five, that fit in the space. DM Mono's letters are
 * all the same width, so this can be worked out without measuring the page.
 */
export function eventsThatFit(
  names: string[],
  width: number,
  maxHeight: number,
) {
  // 16px letters are 9.28px apart, after a 27px number.
  const perLine = Math.floor((width - 27) / 9.28);
  const linesOf = (name: string) => {
    let [lines, used] = [1, 0];
    for (const word of name.split(" ")) {
      if (used > 0 && used + 1 + word.length > perLine) {
        lines++;
        used = word.length;
      } else used += (used > 0 ? 1 : 0) + word.length;
    }
    return Math.min(lines, 2);
  };
  let height = 32 - 4;
  const fits = names.slice(0, 5).findIndex((name) => {
    height += 4 + 24 * linesOf(name);
    return height > maxHeight;
  });
  return names.slice(0, fits === -1 ? 5 : fits);
}

function AttendedEvents({
  names,
  width,
  maxHeight,
}: {
  names: string[];
  width: number;
  maxHeight: number;
}) {
  if (names.length === 0) return null;
  return (
    <div>
      <p className="m-0 font-medium">You attended</p>
      <ol className="m-0 mt-[8px] flex list-none flex-col gap-[4px] p-0">
        {eventsThatFit(names, width, maxHeight).map((name, i) => (
          <li key={i} className="flex gap-[8px]">
            <span className="w-[19px] shrink-0">#{i + 1}</span>
            <span className="line-clamp-2 min-w-0 break-words">{name}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function CountCard({ n, label }: { n: number; label: string }) {
  return (
    <div className="flex w-[161.668px] items-center justify-center bg-[#403127] px-[5.676px] pb-[23.595px] pt-[35.392px]">
      <p className="m-0 whitespace-nowrap font-medium uppercase leading-[29.494px] tracking-[-1.0217px] text-[#add6f7]">
        <span className="text-[51.086px]">{n}</span>
        <br />
        <span className="text-[15.337px]">{label}</span>
      </p>
    </div>
  );
}

// The Figma slide is 674 wide; email is narrowed to 563 and portal stacks it.
const ACTIVITIES_LAYOUT = {
  email: {
    width: EMAIL_WIDTH,
    height: 486,
    title: [15, 30],
    calendar: [170, 160, -1.53],
    horseNote: [253, 222, -5.79],
    attended: [345, 30, 203],
    line: 300,
    cards: [
      [95, 395, -3.74],
      [281.5, 398, 5.95],
      [468, 398, -3.74],
    ],
    cardScale: 1,
    // Bottom right: the dots end 176px into the image, 4px above the line.
    stipple: [139, 120],
  },
  portal: {
    width: PORTAL_WIDTH,
    height: 852,
    // Below the portal's Share and close buttons.
    title: [66.5, 60],
    calendar: [196.5, 209, -1.53],
    horseNote: [285, 271, -5.79],
    attended: [30, 319, 333],
    line: 650,
    cards: [
      [72, 750, -3.74],
      [196.5, 754, 5.95],
      [321, 750, -3.74],
    ],
    cardScale: 0.72,
    // Bottom right: the dots end 176px into the image, 4px above the line.
    stipple: [-31, 470],
  },
} satisfies Record<
  "email" | "portal",
  {
    width: number;
    height: number;
    title: [number, number];
    calendar: At;
    horseNote: At;
    attended: [number, number, number];
    line: number;
    cards: [At, At, At];
    cardScale: number;
    stipple: [number, number];
  }
>;

type ActivitiesProps = {
  mostScansDay: string;
  mostScansDayCount: number;
  attended: string[];
  activities: number;
  workshops: number;
  meals: number;
};

function ActivitiesSlide({
  layout: l,
  mostScansDay,
  mostScansDayCount,
  attended,
  activities,
  workshops,
  meals,
}: ActivitiesProps & {
  layout: (typeof ACTIVITIES_LAYOUT)[keyof typeof ACTIVITIES_LAYOUT];
}) {
  const at = ([x, y, rotate]: At) => ({ x, y, rotate });
  const counts = [
    [activities, plural(activities, "Activity", "Activities")],
    [workshops, plural(workshops, "Workshop")],
    [meals, plural(meals, "Meal Eaten", "Meals Eaten")],
  ] as const;
  return (
    <WrappedFrame width={l.width} height={l.height} className="bg-[#a2ae43]">
      {/* Under everything else on the slide. */}
      <Image
        src="/wrapped/busiest-day-stipple.svg"
        alt=""
        width={424}
        height={330.5}
        className="absolute max-w-none"
        style={{ left: l.stipple[0], top: l.stipple[1] }}
      />
      <p
        className="absolute m-0 w-[260px] text-center text-[24px] font-medium uppercase tracking-[-0.48px] text-[#403127]"
        style={{ left: l.title[0], top: l.title[1] }}
      >
        Your busiest day
      </p>
      <div
        className="absolute left-[15px] border-t-2 border-dashed border-[#40312780]"
        style={{ top: l.line, width: l.width - 30 }}
      />
      {counts.map(([n, label], i) => (
        <Spot key={label} {...at(l.cards[i]!)}>
          <div style={{ transform: `scale(${l.cardScale})` }}>
            <CountCard n={n} label={label} />
          </div>
        </Spot>
      ))}
      <div
        className="absolute text-[16px] uppercase tracking-[-0.32px] text-[#28201c]"
        style={{
          left: l.attended[0],
          top: l.attended[1],
          width: l.attended[2],
        }}
      >
        <AttendedEvents
          names={attended}
          width={l.attended[2]}
          maxHeight={l.line - l.attended[1] - 12}
        />
      </div>
      <Spot {...at(l.calendar)}>
        <div className="relative h-[188.484px] w-[300px] overflow-hidden bg-[#add6f7]">
          <div className="absolute left-1/2 top-[9px] flex -translate-x-1/2 gap-[65px]">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="size-[8.5px] bg-[#485f7e]" />
            ))}
          </div>
          <Spot x={117.58} y={67.59} rotate={1.2}>
            <p className="m-0 whitespace-nowrap text-[40px] font-medium uppercase tracking-[-0.8px] text-[#002f55]">
              {mostScansDay}
            </p>
          </Spot>
          <p
            className="absolute left-[36px] top-[103px] m-0 whitespace-nowrap uppercase tracking-[-0.32px] text-[#002f55]"
            style={{ transform: "rotate(1.53deg)" }}
          >
            <span className="text-[32px]">{mostScansDayCount}</span>
            <span className="text-[16px]">
              {" "}
              {plural(mostScansDayCount, "Scan")}
            </span>
          </p>
        </div>
      </Spot>

      <Spot {...at(l.horseNote)}>
        <AsciiHorseNote
          color="#989ad4"
          fontSize={8.903}
          padding={24.468}
          size={{ width: 115.969, height: 89.891 }}
        />
      </Spot>
    </WrappedFrame>
  );
}

export function WrappedActivities(props: ActivitiesProps) {
  return (
    <Views
      email={<ActivitiesSlide layout={ACTIVITIES_LAYOUT.email} {...props} />}
      portal={<ActivitiesSlide layout={ACTIVITIES_LAYOUT.portal} {...props} />}
    />
  );
}

type TopEvent = { name: string; points: number };

// Back to front, as offsets from the stack center. The front note holds the
// event the hacker earned most from.
const NOTES = [
  { dy: -66, rotate: 0, bg: "#add6f7", ink: "#1c4767" },
  { dy: 0, rotate: 5, bg: "#cad953", ink: "#3b4710" },
  { dy: 66, rotate: -6, bg: "#dbb4c4", ink: "#7a2147" },
];

function NoteStack({
  x,
  y,
  spread,
  events,
}: {
  x: number;
  y: number;
  spread: number;
  events: TopEvent[];
}) {
  // Back to front, so the event with the most points ends up on top.
  const backToFront = [...events].reverse();
  return NOTES.slice(NOTES.length - events.length).map((note, i) => {
    const event = backToFront[i]!;
    const front = i === events.length - 1;
    return (
      <Spot
        key={event.name}
        x={x}
        y={y + note.dy * spread}
        rotate={note.rotate}
      >
        <div
          className="relative h-[208px] w-[205.109px] overflow-hidden p-[15px] text-[16px] tracking-[-0.32px]"
          style={{ backgroundColor: note.bg, color: note.ink }}
        >
          {/* Only one line shows on the notes behind the front one. */}
          <p
            className={`m-0 ${front ? "line-clamp-3" : "line-clamp-1 text-[14px]"}`}
          >
            {front ? event.name : event.name.replace(/^.+ Workshop: /, "")}
          </p>
          <p className="absolute bottom-[15px] left-[15px] m-0">
            <span className="block text-[64px] font-medium leading-none tracking-[-1.28px]">
              {event.points}
            </span>
            {plural(event.points, "point")}
          </p>
        </div>
      </Spot>
    );
  });
}

/** What the hacker spent points on, one line per prize. */
function PrizesNote({ prizes }: { prizes: string[] }) {
  const counts = new Map<string, number>();
  for (const p of prizes) counts.set(p, (counts.get(p) ?? 0) + 1);
  const lines = [...counts].map(([name, n]) =>
    n > 1 ? `${name} x${n}` : name,
  );
  // Four lines fit: every prize, or three and how many are left.
  const shown = lines.slice(0, lines.length > 4 ? 3 : 4);
  return (
    <div className="w-[226px] bg-[#f5fad1] px-[15px] py-[13px] text-[14px] leading-[20px] tracking-[-0.28px] text-[#394a26]">
      <p className="m-0 mb-[4px] font-medium">you traded points for</p>
      {shown.map((line) => (
        <p key={line} className="m-0 truncate">
          {line}
        </p>
      ))}
      {lines.length > shown.length && (
        <p className="m-0">+{lines.length - shown.length} more</p>
      )}
    </div>
  );
}

export function WrappedScavenger({
  earned,
  topEvents,
  prizes,
}: {
  earned: number;
  topEvents: TopEvent[];
  prizes: string[];
}) {
  const events = topEvents.slice(0, NOTES.length);
  return (
    <Views
      email={
        <WrappedFrame width={EMAIL_WIDTH} height={486} className="bg-[#ccd9e3]">
          {/* The prizes go here instead, if there are any. */}
          {prizes.length === 0 && (
            <div className="absolute left-[60px] top-[290px] h-[165px] overflow-hidden">
              <Image
                src="/wrapped/hoof-trail-left.svg"
                alt=""
                width={126}
                height={259}
              />
            </div>
          )}
          <div className="absolute left-[440px] top-[300px] h-[165px] overflow-hidden">
            <Image
              src="/wrapped/hoof-trail-right.svg"
              alt=""
              width={128}
              height={264}
              className="-scale-x-100"
            />
          </div>
          <div className="absolute left-[24px] top-[40px] flex w-[250px] flex-col items-center text-center font-medium uppercase">
            <p className="m-0 text-[36px] leading-[38px] tracking-[-0.72px] text-[#a3421a]">
              U da real scavenger
            </p>
            <p className="m-0 mt-[16px] text-[72px] tracking-[-1.44px] text-[#603825]">
              {earned.toLocaleString()}
            </p>
            <p className="m-0 text-[15px] tracking-[-0.3px] text-[#8a2650]">
              total {plural(earned, "point")} earned
            </p>
          </div>
          <p className="absolute left-[300px] top-[30px] m-0 w-[240px] text-center text-[15px] font-medium uppercase tracking-[-0.3px] text-[#8a2650]">
            Your points came from
          </p>
          <NoteStack x={420} y={250} spread={1} events={events} />
          {prizes.length > 0 && (
            <Spot x={149} y={382} rotate={-3}>
              <PrizesNote prizes={prizes} />
            </Spot>
          )}
        </WrappedFrame>
      }
      portal={
        <WrappedFrame
          width={PORTAL_WIDTH}
          // Room for the prizes under the notes.
          height={prizes.length > 0 ? 1010 : 852}
          className="bg-[#ccd9e3]"
        >
          <Image
            src="/wrapped/hoof-trail-left.svg"
            alt=""
            width={126}
            height={259}
            className="absolute left-0 top-[330px]"
          />
          <Image
            src="/wrapped/hoof-trail-right.svg"
            alt=""
            width={128}
            height={264}
            className="absolute left-[265px] top-[580px] -scale-x-100"
          />
          <p className="absolute left-[20px] top-[46px] m-0 w-[353px] text-center text-[40px] font-medium uppercase tracking-[-0.8px] text-[#a3421a]">
            U da real scavenger
          </p>
          <p className="absolute left-0 top-[165px] m-0 w-full text-center text-[100px] font-medium uppercase tracking-[-2px] text-[#603825]">
            {earned.toLocaleString()}
          </p>
          <p className="absolute left-0 top-[295px] m-0 w-full text-center text-[15px] font-medium uppercase tracking-[-0.3px] text-[#8a2650]">
            total {plural(earned, "point")} earned
          </p>
          <p className="absolute left-0 top-[360px] m-0 w-full text-center text-[15px] font-medium uppercase tracking-[-0.3px] text-[#8a2650]">
            Your points came from
          </p>
          <NoteStack x={196.5} y={590} spread={1} events={events} />
          {prizes.length > 0 && (
            <Spot x={196.5} y={890} rotate={-3} scale={1.2}>
              <PrizesNote prizes={prizes} />
            </Spot>
          )}
        </WrappedFrame>
      }
    />
  );
}

// The share card's note and heading colours, picked to stand out on each
// realm's photo.
const SHARE_COLORS: Record<
  Realm,
  { note: string; ink: string; title: string }
> = {
  desert: { note: "#add6f7", ink: "#002f55", title: "#ffffff" },
  mountain: { note: "#c5bbf0", ink: "#33206b", title: "#ffffff" },
  ocean: { note: "#cad953", ink: "#2f3d12", title: "#062c3a" },
  safari: { note: "#f0b7cd", ink: "#6b1a3e", title: "#ffffff" },
};
// For the few hackers who never picked a horse.
const NO_HORSE = { note: "#add6f7", ink: "#002f55", title: "#c5bbf0" };

const NO_PROJECT = "I was there!";

type ShareProps = {
  horseId: number | null;
  project: string | null;
  /** At most three. */
  stats: { label: string; value: string }[];
};

/**
 * The shareable graphic: the hacker's horse in its realm, with their weekend
 * on one note. 4:5, so Instagram and LinkedIn show it uncropped.
 */
export function WrappedShareCard({ horseId, project, stats }: ShareProps) {
  const horse = getHorse(horseId);
  const colors = horse ? SHARE_COLORS[horse.realm] : NO_HORSE;
  return (
    <WrappedFrame width={499} height={624} className="bg-[#394a26]">
      {horse && (
        <Image
          src={`/wrapped/share/${horse.realm}.webp`}
          alt=""
          unoptimized
          width={1000}
          height={1250}
          className="absolute inset-0 h-full w-full"
        />
      )}
      <p
        className="absolute left-[32px] top-[32px] m-0 text-[42px] font-medium uppercase leading-[42px] tracking-[-0.84px]"
        style={{ color: colors.title }}
      >
        My Hack Western,
        <br />
        Wrapped
      </p>

      <div
        className="absolute left-0 top-[118px] flex w-full items-end justify-center"
        style={{ bottom: 184 }}
      >
        {horse ? (
          <Image
            src={horse.asset
              .replace("/apply/realm/", "/wrapped/share/")
              .replace(".png", ".webp")}
            alt=""
            // The resizer turns it into a JPEG in the downloaded image, which
            // puts a black box behind the horse.
            unoptimized
            width={808}
            height={748}
            className="h-auto max-h-full w-auto max-w-[410px] object-contain"
          />
        ) : (
          <HorseSticker height={300} />
        )}
      </div>

      <div
        className="absolute bottom-[30px] left-[28px] flex w-[443px] flex-col justify-center gap-[12px] px-[22px] font-medium"
        style={{
          height: 176,
          backgroundColor: colors.note,
          color: colors.ink,
          transform: "rotate(-2deg)",
        }}
      >
        <p
          className="m-0 uppercase leading-[1.05] [overflow-wrap:anywhere]"
          style={fitFont(project ?? NO_PROJECT, 399, 34, 2)}
        >
          {project ?? NO_PROJECT}
        </p>
        <div className="flex gap-[26px]">
          {stats.map(({ label, value }) => (
            <p
              key={label}
              className="m-0 whitespace-nowrap text-[15px] tracking-[-0.3px]"
            >
              <span className="block text-[38px] leading-none tracking-[-0.76px]">
                {value}
              </span>
              {label}
            </p>
          ))}
        </div>
      </div>
    </WrappedFrame>
  );
}

/**
 * The end of the email (Figma Desktop 7, 912 wide), scaled down to the email
 * width. The share card links to the portal.
 */
export function WrappedEmailEnd({
  href,
  ...card
}: ShareProps & { href: string }) {
  return (
    <WrappedFrame
      width={912}
      maxWidth={EMAIL_WIDTH}
      className="flex flex-col items-center gap-[29px] bg-[#394a26] pb-[70px] pt-[88.89px]"
    >
      <p className="m-0 w-[422.514px] text-center text-[30px] font-medium uppercase leading-[40px] tracking-[-0.6px] text-[#c5bbf0]">
        Thank you for being a part of Hack Western!
      </p>
      <a
        href={href}
        className="pointer-events-auto flex rotate-[3.15deg] flex-col items-end gap-[18px] rounded-[4px] bg-[#f5fad1] p-[18px] drop-shadow-[16px_16px_12px_#0000001f]"
      >
        <div className="w-[499px] overflow-hidden rounded-[3px]">
          <WrappedShareCard {...card} />
        </div>
        <p className="m-0 whitespace-nowrap text-[16px] font-medium uppercase leading-[2] tracking-[-0.32px] text-[#a12c5e]">
          Shareable image attached to email
        </p>
      </a>
    </WrappedFrame>
  );
}

function scavengerEvents(data: SlideData) {
  const { scans } = data.scavenger;
  // A win is a second scan of the same item, so count each event once.
  const events = [...new Map(scans.map((s) => [s.name, s])).values()];
  const count = (...types: string[]) =>
    events.filter((s) => types.includes(s.type)).length;
  return { scans, events, count };
}

export function shareCardProps(data: SlideData): ShareProps {
  const { profile, project } = data;
  const { count } = scavengerEvents(data);
  const counted = (n: number, word: string, many?: string) =>
    n > 0 && { value: String(n), label: plural(n, word, many) };
  const peakHour = project?.mine?.peakHour;
  return {
    horseId: profile.horseId,
    project: project?.name ?? null,
    // Best first. Everyone has the last two, so no card is empty.
    stats: [
      counted(project?.mine?.commits ?? 0, "commit"),
      peakHour != null && { value: hourLabel(peakHour), label: "busiest hour" },
      counted(count("activity"), "activity", "activities"),
      counted(count("workshop", "sponsor_workshop"), "workshop"),
      counted(count("meal"), "meal"),
      counted(project?.teamCommits ?? 0, "team commit"),
      profile.checkInOrder != null && {
        value: ordinal(profile.checkInOrder),
        label: "to check in",
      },
      profile.signedInAt && {
        value: eventTime(new Date(profile.signedInAt)),
        label: "checked in",
      },
    ]
      .filter((stat) => !!stat)
      .slice(0, 3),
  };
}

/** Every wrapped slide for one hacker, in order. */
export function WrappedSlides({
  data,
  view = "portal",
  portalHref,
  showAttachment = false,
}: {
  data: SlideData;
  view?: WrappedView;
  /** Where the email's share card links to: the portal with the wrapped open. */
  portalHref: string;
  /** Email preview: also show the share card image attached to the email. */
  showAttachment?: boolean;
}) {
  const { profile, scavenger, project } = data;
  const { scans, events, count } = scavengerEvents(data);
  const pointsByEvent = new Map<string, number>();
  for (const s of scans)
    pointsByEvent.set(s.name, (pointsByEvent.get(s.name) ?? 0) + s.points);
  const topEvents = [...pointsByEvent]
    .filter(([, points]) => points > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, points]) => ({ name, points }));
  const card = shareCardProps(data);
  const mostScans = mostScansDay(scans.map((s) => new Date(s.at)));

  return (
    <ViewContext.Provider value={view}>
      <div className="flex w-full flex-col items-center">
        <WrappedIntro firstName={profile.firstName} />
        {profile.signedInAt && (
          <WrappedCheckIn
            signedInAt={new Date(profile.signedInAt)}
            order={profile.checkInOrder}
          />
        )}
        {project && <WrappedProject {...project} />}
        {mostScans && (
          <WrappedActivities
            mostScansDay={mostScans.day}
            mostScansDayCount={mostScans.count}
            attended={events
              .filter((s) =>
                ["activity", "workshop", "sponsor_workshop"].includes(s.type),
              )
              .map((s) => s.name)}
            activities={count("activity")}
            workshops={count("workshop", "sponsor_workshop")}
            meals={count("meal")}
          />
        )}
        {topEvents.length > 0 && (
          <WrappedScavenger
            earned={scavenger.earned}
            topEvents={topEvents}
            prizes={scavenger.prizes}
          />
        )}
        {view === "email" && <WrappedEmailEnd href={portalHref} {...card} />}
        {view === "email" && showAttachment && (
          <div className="mt-8 flex w-full flex-col items-center gap-2">
            <p className="m-0 text-sm font-medium uppercase tracking-wide text-[#4a5d73]">
              Attached image
            </p>
            <WrappedShareCard {...card} />
          </div>
        )}
      </div>
    </ViewContext.Provider>
  );
}
