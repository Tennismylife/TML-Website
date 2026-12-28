"use client";

import React from "react";

export type MascotState = "idle" | "typing" | "working" | "happy" | "error";

interface TennisMascotProps {
  state: MascotState;
  tour: "ATP" | "WTA";
}

const STATUS_TEXT: Record<MascotState, string> = {
  idle: "Hi! I'm Timi, how can I help you?",
  typing: "Ooh, great question! Go ahead…",
  working: "Digging through the records vault…",
  happy: "Found it! Here are the results",
  error: "Oops, couldn't grab that one",
};

export default function TennisMascot({ state, tour }: TennisMascotProps) {
  const isWta = tour === "WTA";
  const primary = isWta ? "#db2777" : "#0284c7";
  const primaryLight = isWta ? "#F4A7B9" : "#89CFF0";
  const primaryDark = isWta ? "#9d174d" : "#075985";

  return (
    <div className="flex items-center gap-4 select-none">
      <style>{`
        @keyframes mascotBodyIdle {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          50% { transform: translateY(-4px) rotate(1deg); }
        }
        @keyframes mascotBodyWork {
          0%, 100% { transform: translateX(0px) translateY(0px) rotate(-3deg); }
          25% { transform: translateX(4px) translateY(-3px) rotate(3deg); }
          50% { transform: translateX(0px) translateY(-1px) rotate(-2deg); }
          75% { transform: translateX(-4px) translateY(-3px) rotate(3deg); }
        }
        @keyframes mascotBodyHop {
          0%, 100% { transform: translateY(0px) scale(1, 1); }
          30% { transform: translateY(-12px) scale(0.96, 1.05); }
          60% { transform: translateY(0px) scale(1.04, 0.96); }
        }
        @keyframes mascotBlink {
          0%, 92%, 100% { transform: scaleY(1); }
          95% { transform: scaleY(0.1); }
        }
        @keyframes mascotLens {
          0%, 100% { transform: translate(0px, 0px) rotate(-10deg); }
          50% { transform: translate(6px, -6px) rotate(14deg); }
        }
        @keyframes mascotSparkle {
          0%, 100% { opacity: 0.2; transform: scale(0.65); }
          50% { opacity: 1; transform: scale(1.25); }
        }
        @keyframes mascotRacketWave {
          0%, 100% { transform: rotate(-16deg); }
          50% { transform: rotate(22deg); }
        }
        @keyframes mascotFootStep {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-3px); }
        }
        .fm-idle { animation: mascotBodyIdle 2.8s ease-in-out infinite; transform-origin: 55px 110px; }
        .fm-typing { transform: translateY(-2px) rotate(3deg); transition: transform 0.25s ease; transform-origin: 55px 110px; }
        .fm-working { animation: mascotBodyWork 0.72s ease-in-out infinite; transform-origin: 55px 110px; }
        .fm-happy { animation: mascotBodyHop 0.85s ease-in-out 2; transform-origin: 55px 116px; }
        .fm-error { transform: rotate(-6deg); transition: transform 0.3s ease; transform-origin: 55px 110px; }
        .fm-blink { animation: mascotBlink 4.2s ease-in-out infinite; transform-origin: center; transform-box: fill-box; }
        .fm-lens { animation: mascotLens 0.8s ease-in-out infinite; transform-origin: 76px 72px; }
        .fm-racket { animation: mascotRacketWave 0.6s ease-in-out infinite; transform-origin: 31px 70px; }
        .fm-foot-l { animation: mascotFootStep 0.36s ease-in-out infinite; }
        .fm-foot-r { animation: mascotFootStep 0.36s ease-in-out 0.18s infinite; }
        .fm-sparkle-1 { animation: mascotSparkle 0.9s ease-in-out infinite; transform-box: fill-box; transform-origin: center; }
        .fm-sparkle-2 { animation: mascotSparkle 0.9s ease-in-out 0.3s infinite; transform-box: fill-box; transform-origin: center; }
        .fm-sparkle-3 { animation: mascotSparkle 0.9s ease-in-out 0.55s infinite; transform-box: fill-box; transform-origin: center; }
      `}</style>

      {/* Larger Full-Body SVG Tennis Mascot */}
      <div className="relative h-32 w-28 shrink-0" aria-hidden="true">
        <svg viewBox="0 0 110 130" className="h-full w-full overflow-visible">
          <defs>
            <radialGradient id={`fbBallGrad-${tour}`} cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#eeff78" />
              <stop offset="55%" stopColor="#c6e62f" />
              <stop offset="100%" stopColor="#89ae12" />
            </radialGradient>
            <clipPath id={`fbBallClip-${tour}`}>
              <circle cx="55" cy="36" r="24" />
            </clipPath>
          </defs>

          {/* Ground shadow */}
          <ellipse cx="55" cy="120" rx="26" ry="5.5" fill="rgba(0,0,0,0.42)" />

          {/* Sparkles when happy or working */}
          {(state === "happy" || state === "working") && (
            <>
              <path
                className="fm-sparkle-1"
                d="M18 14 L20 19 L25 21 L20 23 L18 28 L16 23 L11 21 L16 19 Z"
                fill={state === "happy" ? "#facc15" : primaryLight}
              />
              <path
                className="fm-sparkle-2"
                d="M94 12 L96 17 L101 19 L96 21 L94 26 L92 21 L87 19 L92 17 Z"
                fill={state === "happy" ? "#34d399" : "#facc15"}
              />
              <path
                className="fm-sparkle-3"
                d="M98 48 L99.5 51.5 L103 53 L99.5 54.5 L98 58 L96.5 54.5 L93 53 L96.5 51.5 Z"
                fill={primaryLight}
              />
            </>
          )}

          {/* Main animated full-body group */}
          <g className={`fm-${state}`}>
            {/* Legs */}
            <g className={state === "working" ? "fm-foot-l" : ""}>
              <rect x="42" y="95" width="9" height="17" rx="4.5" fill="#d9f059" stroke="#1e293b" strokeWidth="1.4" />
              {/* Left sneaker */}
              <path
                d="M35 113 Q35 107 43 107 L51 107 Q54 107 54 111 L54 116 Q54 118 51 118 L37 118 Q35 118 35 115 Z"
                fill="#f8fafc"
                stroke="#1e293b"
                strokeWidth="1.4"
              />
              <path d="M35 115 L54 115" stroke={primary} strokeWidth="2.6" />
              <circle cx="42" cy="111.5" r="1.4" fill={primary} />
            </g>

            <g className={state === "working" ? "fm-foot-r" : ""}>
              <rect x="59" y="95" width="9" height="17" rx="4.5" fill="#d9f059" stroke="#1e293b" strokeWidth="1.4" />
              {/* Right sneaker */}
              <path
                d="M56 111 Q56 107 59 107 L67 107 Q75 107 75 113 L75 115 Q75 118 73 118 L59 118 Q56 118 56 116 Z"
                fill="#f8fafc"
                stroke="#1e293b"
                strokeWidth="1.4"
              />
              <path d="M56 115 L75 115" stroke={primary} strokeWidth="2.6" />
              <circle cx="68" cy="111.5" r="1.4" fill={primary} />
            </g>

            {/* Shorts / athletic skirt */}
            {isWta ? (
              <path
                d="M37 83 L73 83 L78 97 Q55 101 32 97 Z"
                fill={primaryDark}
                stroke="#1e293b"
                strokeWidth="1.5"
              />
            ) : (
              <path
                d="M38 83 L72 83 L74 98 Q64 100 57 98 L55 92 L53 98 Q46 100 36 98 Z"
                fill={primaryDark}
                stroke="#1e293b"
                strokeWidth="1.5"
              />
            )}
            <path d="M38 84.5 Q55 87.5 72 84.5" fill="none" stroke={primaryLight} strokeWidth="2" />

            {/* Left arm + tennis racket */}
            <g className={state === "happy" ? "fm-racket" : ""}>
              <path
                d="M38 64 Q27 67 24 76"
                fill="none"
                stroke="#d9f059"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M38 64 Q27 67 24 76"
                fill="none"
                stroke="#1e293b"
                strokeWidth="1.3"
                strokeLinecap="round"
                opacity="0.35"
              />
              {/* Sweatband on wrist */}
              <rect x="20" y="72" width="7" height="4.5" rx="2" fill={primaryLight} stroke="#1e293b" strokeWidth="1" transform="rotate(-20 23.5 74)" />
              {/* Racket handle + head */}
              <line x1="23" y1="74" x2="15" y2="54" stroke="#e2e8f0" strokeWidth="3.2" strokeLinecap="round" />
              <line x1="23" y1="74" x2="20" y2="66" stroke={primaryDark} strokeWidth="3.8" strokeLinecap="round" />
              <ellipse cx="12" cy="46" rx="8.5" ry="12" fill="rgba(255,255,255,0.12)" stroke={primary} strokeWidth="2.8" />
              {/* Strings */}
              <g stroke="rgba(255,255,255,0.5)" strokeWidth="0.9">
                <line x1="5" y1="42" x2="19" y2="42" />
                <line x1="4" y1="46" x2="20" y2="46" />
                <line x1="5" y1="50" x2="19" y2="50" />
                <line x1="9" y1="35" x2="9" y2="57" />
                <line x1="12" y1="34" x2="12" y2="58" />
                <line x1="15" y1="35" x2="15" y2="57" />
              </g>
              {/* Hand */}
              <circle cx="24" cy="76" r="4.5" fill="#e5f76e" stroke="#1e293b" strokeWidth="1.3" />
            </g>

            {/* Right arm (waves lens when working, fist pump when happy) */}
            <g className={state === "working" ? "fm-lens" : ""}>
              <path
                d={state === "happy" ? "M72 64 Q85 56 88 45" : state === "working" ? "M72 65 Q83 68 86 60" : "M72 65 Q82 70 84 80"}
                fill="none"
                stroke="#d9f059"
                strokeWidth="8"
                strokeLinecap="round"
              />
              {/* Right wrist sweatband */}
              <circle
                cx={state === "happy" ? 88 : state === "working" ? 86 : 84}
                cy={state === "happy" ? 45 : state === "working" ? 60 : 80}
                r="4.5"
                fill="#e5f76e"
                stroke="#1e293b"
                strokeWidth="1.3"
              />
              {state === "working" && (
                <g>
                  <line x1="86" y1="60" x2="94" y2="48" stroke="#cbd5e1" strokeWidth="3.2" strokeLinecap="round" />
                  <circle cx="96" cy="40" r="9.5" fill="rgba(186,230,253,0.35)" stroke="#f8fafc" strokeWidth="2.8" />
                  <path d="M91 36 A5 5 0 0 1 97 34" fill="none" stroke="rgba(255,255,255,0.85)" strokeWidth="1.4" strokeLinecap="round" />
                </g>
              )}
            </g>

            {/* Torso / Tennis Jersey */}
            <path
              d="M37 60 Q55 55 73 60 L75 84 Q55 88 35 84 Z"
              fill={primary}
              stroke="#1e293b"
              strokeWidth="1.6"
            />
            {/* Collar & chest stripe */}
            <path d="M44 59 Q55 66 66 59" fill="none" stroke="#ffffff" strokeWidth="2.6" strokeLinecap="round" />
            <rect x="36" y="71" width="38" height="4.5" fill={primaryLight} opacity="0.85" />
            {/* Tiny tour label on jersey */}
            <text
              x="55"
              y="81.5"
              textAnchor="middle"
              fill="#ffffff"
              fontSize="7"
              fontWeight="800"
              letterSpacing="0.8"
            >
              {tour}
            </text>

            {/* Tennis ball head */}
            <circle cx="55" cy="36" r="24" fill={`url(#fbBallGrad-${tour})`} stroke="#1e293b" strokeWidth="1.6" />

            {/* Tennis ball seams */}
            <g clipPath={`url(#fbBallClip-${tour})`} fill="none" stroke="rgba(255,255,255,0.88)" strokeWidth="2.8">
              <path d="M36 13 Q49 36 36 59" />
              <path d="M74 13 Q61 36 74 59" />
            </g>

            {/* Sweatband */}
            <g clipPath={`url(#fbBallClip-${tour})`}>
              <path d="M29 20 Q55 26 81 20 L81 26.5 Q55 32.5 29 26.5 Z" fill={primary} />
              <path d="M29 22.8 Q55 28.8 81 22.8" fill="none" stroke={primaryLight} strokeWidth="1.4" opacity="0.95" />
            </g>

            {/* Eyes */}
            {state === "happy" ? (
              <g fill="none" stroke="#0f172a" strokeWidth="2.8" strokeLinecap="round">
                <path d="M42 37 Q46.5 31 51 37" />
                <path d="M59 37 Q63.5 31 68 37" />
              </g>
            ) : (
              <g className="fm-blink">
                <ellipse
                  cx={state === "typing" ? 47 : 46}
                  cy={state === "typing" ? 39 : 37}
                  rx="3.4"
                  ry={state === "working" ? 2.8 : 4.2}
                  fill="#0f172a"
                />
                <ellipse
                  cx={state === "typing" ? 65 : 64}
                  cy={state === "typing" ? 39 : 37}
                  rx="3.4"
                  ry={state === "working" ? 2.8 : 4.2}
                  fill="#0f172a"
                />
                <circle cx={state === "typing" ? 48 : 47} cy={state === "typing" ? 37.5 : 35.5} r="1.3" fill="#ffffff" />
                <circle cx={state === "typing" ? 66 : 65} cy={state === "typing" ? 37.5 : 35.5} r="1.3" fill="#ffffff" />
              </g>
            )}

            {/* Rosy cheeks */}
            <ellipse cx="40" cy="43" rx="3.3" ry="1.8" fill="rgba(244,63,94,0.38)" />
            <ellipse cx="70" cy="43" rx="3.3" ry="1.8" fill="rgba(244,63,94,0.38)" />

            {/* Mouth */}
            {state === "working" ? (
              <circle cx="55" cy="47.5" r="2.6" fill="#0f172a" />
            ) : state === "error" ? (
              <path d="M50 49.5 Q55 46 60 49.5" fill="none" stroke="#0f172a" strokeWidth="2.3" strokeLinecap="round" />
            ) : state === "happy" ? (
              <path d="M49 46 Q55 53 61 46 Z" fill="#0f172a" />
            ) : (
              <path d="M50 46.5 Q55 50.5 60 46.5" fill="none" stroke="#0f172a" strokeWidth="2.3" strokeLinecap="round" />
            )}
          </g>
        </svg>
      </div>

      {/* Cool Comic Speech Bubble */}
      <div
        className="relative max-w-xs rounded-2xl rounded-bl-md px-4 py-2.5 shadow-xl backdrop-blur-md transition-all duration-200"
        style={{
          background: isWta
            ? "linear-gradient(135deg, rgba(15,23,42,0.92) 0%, rgba(131,24,67,0.55) 100%)"
            : "linear-gradient(135deg, rgba(15,23,42,0.92) 0%, rgba(7,89,133,0.55) 100%)",
          border: `1.5px solid ${primaryLight}88`,
          boxShadow: isWta
            ? "0 8px 24px rgba(219,39,119,0.28), inset 0 1px 0 rgba(255,255,255,0.12)"
            : "0 8px 24px rgba(2,132,199,0.28), inset 0 1px 0 rgba(255,255,255,0.12)",
        }}
      >
        <span
          aria-hidden="true"
          className="absolute -left-2 bottom-4 h-3.5 w-3.5 rotate-45"
          style={{
            background: "rgba(15,23,42,0.94)",
            borderLeft: `1.5px solid ${primaryLight}88`,
            borderBottom: `1.5px solid ${primaryLight}88`,
          }}
        />
        <div className="mb-1 flex items-center gap-1.5">
          <span
            className="inline-block rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white"
            style={{ backgroundColor: primary }}
          >
            Timi
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-300/90">
            {tour} Assistant
          </span>
          {state === "working" && (
            <span
              className="ml-auto inline-block h-2 w-2 rounded-full animate-ping"
              style={{ backgroundColor: primaryLight }}
            />
          )}
        </div>
        <p className="text-xs sm:text-sm font-bold leading-snug text-white">
          {STATUS_TEXT[state]}
        </p>
      </div>
    </div>
  );
}
