import { motion } from 'framer-motion'
export function SymbolMark() {
  return (
    <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="10" fill="var(--action)" />
      <path d="M8 31 16 9h11q8 0 5 8-2 5-8 5l5 9h-6l-6-12h7q3 0 3-3t-3-2h-5l-6 17" fill="#fffef6" />
      <path d="M7 26h11M9 21h7" stroke="#fffef6" strokeWidth="2" />
    </svg>
  )
}
export function Express() {
  return (
    <svg
      viewBox="0 0 760 480"
      className="express"
      role="img"
      aria-label="Illustration of a red and ivory electric express train beneath overhead lines, with the setting sun over the hills"
    >
      <defs>
        <pattern id="blueprint" width="33" height="33" patternUnits="userSpaceOnUse">
          <path d="M33 0H0V33" fill="none" stroke="#788aaa" strokeOpacity=".18" strokeWidth=".9" />
        </pattern>
        <pattern id="grill" width="4" height="4" patternUnits="userSpaceOnUse">
          <path d="M1 0V4" stroke="var(--hill)" strokeWidth="1.4" />
        </pattern>
        <linearGradient id="metal" x1="0" x2=".18" y1="0" y2="1">
          <stop stopColor="#ffffff" />
          <stop offset=".54" stopColor="#eef1f3" />
          <stop offset="1" stopColor="#bdcada" />
        </linearGradient>
        <linearGradient id="glass">
          <stop stopColor="var(--night)" />
          <stop offset=".72" stopColor="var(--sky)" />
          <stop offset="1" stopColor="var(--hill)" />
        </linearGradient>
        <linearGradient id="fade">
          <stop stopColor="white" stopOpacity="0" />
          <stop offset=".17" stopColor="white" />
          <stop offset="1" stopColor="white" />
        </linearGradient>
        <mask id="soft">
          <rect width="760" height="480" fill="url(#fade)" />
        </mask>
        <g id="mast" fill="none" stroke="#526783" strokeWidth="2">
          <path d="M0 300V0h6v300m-6-195h-92l92-53m-80 53 52-30m20 30v13h-50l-9 6M0 85h42L6 53M0 18l-92 87" />
          <path d="M1 2v290M5 2v290" strokeWidth="1" />
          <path d="M-60 102v6m4-6v6m4-6v6m4-6v6m4-6v6" strokeWidth="3" />
        </g>
        <g id="wheel">
          <circle r="21" fill="var(--night)" />
          <circle r="15" fill="none" stroke="#455579" strokeWidth="3" />
          <circle r="6" fill="#8597af" />
        </g>
      </defs>
      <g mask="url(#soft)">
        <rect width="760" height="430" y="20" fill="url(#blueprint)" />
        <circle cx="466" cy="158" r="113" fill="#ff7545" />
        <path
          d="M43 267 119 236 180 229 251 176 284 192 332 174 396 215 460 185 486 200 579 121 635 151 677 126 760 158V333H38"
          fill="#ced8e5"
        />
        <path
          d="M221 222 254 186 261 199 279 198 314 216 245 199M495 203 578 122 624 155 575 141 565 155 549 156"
          fill="#ecf0f3"
        />
        <path
          d="M80 268 195 221 255 250 342 208 394 220 440 208 495 214 621 168 710 183 760 160V350H38"
          fill="#a8bcd3"
        />
        <path d="M88 293 150 264 238 268 328 240 366 246 503 213 640 230 760 185V357H60" fill="#849fbe" />
        <g fill="#6f8caf">
          {Array.from({ length: 40 }, (_, i) => (
            <rect key={i} x={45 + i * 19} y={264 - ((i * 47) % 38)} width={12 + (i % 7)} height="97" />
          ))}
        </g>
        <g stroke="#fff" strokeWidth="3">
          <path d="M130 139h188m-174 8h111M408 107h117m-80 7h159M20 200h154" />
        </g>
        <g opacity=".84">
          <use href="#mast" transform="translate(269 161) scale(.52)" />
          <use href="#mast" transform="translate(137 215) scale(.36)" />
          <use href="#mast" transform="translate(635 32) scale(1.18)" />
          <g fill="none" stroke="#364e73">
            <path
              d="M44 283Q193 258 271 188Q512 152 635 66Q715 53 800 10M44 288 268 217 635 156 805 124M44 290 268 222 635 170 790 146"
              strokeWidth="1.7"
            />
            <path d="M337 173v32m61-47v36m61-56v47m61-70v60m61-80v70M168 248v3m51-23v4" />
          </g>
        </g>
        <path d="M0 343 760 284V405L0 353Z" fill="#475676" />
        <path d="M10 351 760 389V398L10 353M33 356 760 430V436L33 357" fill="var(--ridge)" />
        <path
          d="M0 358 760 449M250 380 760 465M540 420 760 458"
          fill="none"
          stroke="#94a5bb"
          strokeWidth="2"
        />
        <path d="M0 345 760 367M0 354 760 416" stroke="#e6ebf1" strokeWidth="4" />
        <g fill="none" stroke="var(--ridge)" opacity=".7">
          {Array.from({ length: 19 }, (_, i) => (
            <path
              key={i}
              d={
                'M' +
                (26 + i * i * 2.4) +
                ' ' +
                (354 + i * i * 0.18) +
                'l' +
                (7 + i * 3) +
                ' -' +
                (1 + i * 0.8)
              }
            />
          ))}
        </g>
        <motion.g initial={{ x: 32 }} animate={{ x: 0 }} transition={{ duration: 1, ease: 'easeOut' }}>
          <path d="M73 323 760 246V368L115 343Z" fill="var(--night)" />
          <g>
            <use href="#wheel" x="569" y="346" />
            <use href="#wheel" x="617" y="347" />
            <use href="#wheel" x="705" y="349" />
            <use href="#wheel" x="752" y="350" />
          </g>
          <path d="M545 353h99m35 1h99" fill="none" stroke="#405679" strokeWidth="9" />
          <path d="m390 230 35-38-41-2 26 40m-41-39 78-2" stroke="#1b2d4b" strokeWidth="3" fill="none" />
          <path d="M642 186 760 165V347L642 342Z" fill="url(#metal)" stroke="#7188a7" />
          <path d="M655 217 760 198V277L655 289Z" fill="var(--action)" />
          <path d="m650 297 110-11v6l-110 10Z" fill="var(--horizon)" />
          <path d="M658 323 760 317V346L658 343Z" fill="var(--ridge)" />
          <path d="M664 207 684 204V324L664 325Z" fill="none" stroke="#7188a7" />
          <g fill="var(--night)">
            {[669, 694, 725, 756].map((x, i) => (
              <rect
                key={x}
                x={x}
                y={337}
                width={i ? 23 : 11}
                height={i ? 42 : 34}
                rx="4"
                transform="skewY(-9)"
              />
            ))}
          </g>
          <path
            d="M93 342Q73 338 84 319L164 270Q247 229 333 225L623 178Q643 174 645 196V342L404 353Q216 362 93 342Z"
            fill="url(#metal)"
            stroke="#6a819f"
            strokeWidth="1.5"
          />
          <path d="M90 340Q139 351 229 341L475 318 643 314V344L398 353Q160 365 90 340" fill="var(--ridge)" />
          <path d="M84 320Q105 289 190 268L316 247 265 277Q130 289 84 320" fill="#fff" />
          <path
            d="M120 296Q196 222 306 226L405 214 305 249Q284 257 249 265L164 279Q144 282 120 296"
            fill="var(--night)"
          />
          <path d="M145 278Q211 227 292 233L245 257Q237 262 212 264Z" fill="url(#glass)" />
          <path d="m186 256 31-13 51-6-44 18Z" fill="#607ea4" />
          <path d="m211 267 58-34M128 286q115-17 130-26" stroke="#0a1429" strokeWidth="3" fill="none" />
          <path d="M216 311Q282 262 384 251L643 210V285L357 306Q313 309 267 319L121 338Z" fill="var(--action)" />
          <path
            d="M102 335Q210 332 275 317L411 299 643 282V289L412 306 274 324Q202 338 102 335"
            fill="var(--horizon)"
          />
          <path d="M256 298Q293 270 333 267L346 266 307 291Z" fill="#132844" />
          <path d="M322 249 342 233 371 230V327L329 331Z" stroke="#8d9cb4" fill="none" />
          <path d="m340 259 22-4v32l-22 2Z" fill="var(--night)" />
          {[388, 426, 465, 505, 547, 590].map((x, i) => (
            <g key={x} transform={'translate(' + x + ' ' + (262 - i * 5.8) + ') skewY(-7)'}>
              <rect width={28 + i * 1.5} height={32 + i * 1.4} rx="5" fill="var(--night)" />
              <path d="M3 5h21L3 22Z" fill="#324e74" />
            </g>
          ))}
          <path d="M377 239 635 194M383 245 635 201" stroke="#082030" strokeWidth="2" />
          <path d="M112 306 164 292Q172 291 164 299L135 311 111 314Z" fill="#19294b" />
          <path d="m120 308 32-9" stroke="#ffefd9" strokeWidth="4" />
          <path d="M98 326 121 322 109 330H94Z" fill="#788ea8" />
          <path d="M155 318Q201 280 262 278L214 305Z" fill="#91a8c5" opacity=".65" />
          <rect x="563" y="304" width="61" height="11" fill="url(#grill)" transform="rotate(-3 563 304)" />
          <text
            x="428"
            y="318"
            transform="rotate(-4 428 318)"
            fontSize="12"
            fontWeight="850"
            fill="var(--ridge)"
            fontStyle="italic"
          >
            RailLock
          </text>
          <path d="M643 185V342L654 344V185" fill="var(--ridge)" />
        </motion.g>
        <g stroke="currentColor" strokeWidth="1" opacity=".7">
          <path d="M231 92h14m-7-7v14M554 398h14m-7-7v14M82 238h14m-7-7v14" />
        </g>
      </g>
    </svg>
  )
}
