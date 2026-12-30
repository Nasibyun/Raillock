export function Panorama() {
  return (
    <svg
      className="panorama"
      viewBox="0 0 400 146"
      preserveAspectRatio="xMidYMid slice"
      aria-label="Express train in the mountains at sunset"
      role="img"
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".5" stopColor="var(--horizon)" />
          <stop offset=".82" stopColor="#e6d5a2" />
          <stop offset="1" stopColor="#c38260" />
        </linearGradient>
        <linearGradient id="cab" x2=".05" y2="1">
          <stop stopColor="#fffde8" />
          <stop offset=".43" stopColor="#f9fafa" />
          <stop offset=".5" stopColor="#b7c6ca" />
          <stop offset=".7" stopColor="#9eaab8" />
          <stop offset="1" stopColor="#384459" />
        </linearGradient>
        <linearGradient id="sides" x2="1" y2=".15">
          <stop stopColor="var(--ridge)" />
          <stop offset=".8" stopColor="var(--sky)" />
          <stop offset="1" stopColor="#030f1e" />
        </linearGradient>
        <radialGradient id="glow">
          <stop stopColor="#ffeabe" />
          <stop stopColor="#ffb45d" offset="1" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="beam">
          <stop stopColor="#fff7bc" />
          <stop stopColor="#ffcf80" offset="1" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path fill="url(#sky)" d="M0 0H400V146H0Z" />
      <circle cx="303" cy="61" r="82" fill="url(#glow)" />
      <circle cx="303" cy="61" r="27" fill="#ffe6ad" />
      <path
        fill="#ffdfb0"
        opacity=".54"
        d="M193 44l110-2-39 3zm-167 9 163-2-60 3zm283 2 93-4v2zm-68 12 80-2-39 3z"
      />
      <path
        fill="var(--hill)"
        d="M0 54 36 63 89 41 128 66 156 48 210 70 243 56 290 79 323 65 331 68 390 39 400 43V127H0"
      />
      <path
        fill="var(--ridge)"
        d="M0 44 41 78 87 58 116 73 180 62 215 83 247 75 278 88 315 69 324 77 353 66 400 50V128H0"
      />
      <path fill="var(--night)" d="M0 65 90 78 178 73 243 89 288 94 351 74 374 77 400 65V132H0" />
      <g fill="none" stroke="var(--night)" strokeWidth="1.3">
        <path d="M32 -5v120m4-120v120M29 14h70L36 30m0 0 28-16M354 25v94m3-94v94m-37-80h41l-9 11z" />
        <path
          strokeWidth=".8"
          d="M0 18Q188 40 355 40L400 43M0 6Q183 29 355 32L400 37M88 14v11M184 22v13M278 30v8M324 32v8"
        />
        <path strokeWidth="2.6" d="M122 76l-25-23 37-21m-24-2 40 3m-12 39-26-20 22-17" />
      </g>
      <path fill="var(--ridge)" d="M0 108 400 118V146H0Z" />
      <path fill="var(--night)" d="M0 118 400 128V146H0Z" />
      <path stroke="#71929e" strokeWidth="2" d="M0 120 400 131M0 128 400 137" />
      <path stroke="#7b8c97" strokeDasharray="20 11 33 8" opacity=".5" strokeWidth="4" d="M0 124 400 136" />
      <path fill="#050e1a" d="M-5 79 226 64Q259 66 286 85L333 109 322 126 0 118Z" />
      <path
        fill="url(#cab)"
        stroke="#0d2234"
        d="M-2 72 213 57Q253 55 274 71L321 96Q337 104 341 111 341 119 324 121L295 122-2 110Z"
      />
      <path
        fill="var(--action)"
        d="M0 74 221 60Q240 57 259 66L240 65 0 77ZM0 99 230 95Q256 94 278 102L325 110 308 115 0 104Z"
      />
      <path fill="url(#sides)" d="M0 79 228 66 246 68Q260 69 277 80L310 99Q286 101 258 93L0 96Z" />
      <path fill="#061222" d="M252 67Q267 65 283 75L319 95Q325 98 312 99L294 96Z" />
      <path fill="var(--horizon)" d="M263 69 277 73 307 90 289 86Z" opacity=".72" />
      {Array.from({ length: 12 }, (_, i) => (
        <g key={i}>
          <rect x={i * 19 - 3} y={81 - i * 0.93} width="14" height={10 + i * 0.54} rx="2" fill="var(--night)" />
          <rect
            x={i * 19 - 2}
            y={82 - i * 0.93}
            width="11"
            height="3"
            rx="1"
            fill="#ffdb90"
            opacity={i % 3 === 1 ? 0.9 : 0.44}
          />
        </g>
      ))}
      <g stroke="#2a4356" strokeWidth="3">
        <path d="M68 68v44M181 60v56" />
      </g>
      <path fill="var(--sky)" d="M0 104 239 104Q263 104 293 114L315 116 287 120 0 110Z" />
      <path fill="var(--action)" d="M266 103 296 109 321 109 337 106 341 111 327 116 309 117Z" />
      <path fill="#061723" d="M276 98 301 103 307 110 292 107Z" />
      <path stroke="#fff4bd" strokeWidth="3.5" strokeLinecap="round" d="M286 102 299 105M332 105l4 2" />
      <path fill="url(#beam)" opacity=".6" d="M297 104 402 100V126L297 106Z" />
      <path stroke="#85989e" strokeWidth="1" strokeDasharray="28 15 83 18" d="M0 136 400 145M0 141 129 145" />
    </svg>
  )
}
