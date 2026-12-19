// The landscape stays anchored to the right edge as the queue changes width.
export function Sky() {
  return (
    <svg className="sky" viewBox="0 0 400 230" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="twilight" x1=".3" x2=".78" y1="0" y2="1">
          <stop stopColor="#292351" />
          <stop offset=".42" stopColor="#5e53ae" />
          <stop offset=".72" stopColor="#ad89cf" />
          <stop offset=".94" stopColor="#ffb797" />
        </linearGradient>
        <linearGradient id="shade">
          <stop stopColor="#231d51" stopOpacity=".97" />
          <stop offset=".6" stopColor="#463589" stopOpacity=".56" />
          <stop offset="1" stopColor="#62549c" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="afterglow">
          <stop stopColor="#ffe6aa" stopOpacity=".85" />
          <stop offset="1" stopColor="#ffac99" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path fill="url(#twilight)" d="M0 0h400v230H0z" />
      <circle cx="349" cy="163" r="93" fill="url(#afterglow)" />
      <circle cx="349" cy="163" r="30" fill="#ffe2af" />
      <path
        fill="#b486c8"
        d="M80 210Q175 171 201 176L259 151Q272 147 300 162L322 165L367 174L400 152V230H80Z"
      />
      <path
        fill="#8b74c2"
        d="M80 172L126 146Q139 144 167 157L216 159L281 178Q310 185 357 169L400 158V230H80Z"
      />
      <path
        fill="#6359a4"
        d="M0 161Q52 137 93 160C145 177 178 188 215 178S272 153 314 171Q352 185 400 181V230H0Z"
      />
      <path
        fill="#433478"
        d="M0 153Q24 158 62 171C117 189 159 159 214 181S300 201 353 186L400 168V230H0Z"
      />
      <path fill="url(#shade)" d="M0 0h400v230H0z" />
      <path fill="#302354" d="M0 178Q50 180 108 207Q205 224 270 206L350 190L400 179V230H0Z" />
      {[
        [71, 59],
        [134, 8],
        [199, 27],
        [277, 12],
        [211, 67],
        [355, 66],
        [295, 51],
        [379, 92],
        [237, 146],
        [273, 122],
        [308, 80],
        [194, 146],
        [55, 157],
      ].map(([x, y], index) => (
        <circle key={x} cx={x} cy={y} r={index % 3 ? 0.85 : 1.25} opacity=".65" fill="white" />
      ))}
      <path
        fill="#ffedcd"
        d="M285 62q1 5 5 5-4 0-5 5-1-5-5-5 4 0 5-5M369 109q.5 4 4 4-3.5 0-4 4-.5-4-4-4 3.5 0 4-4"
      />
      <path
        className="sky-trail"
        stroke="#fff6e8"
        strokeOpacity=".73"
        strokeWidth="1.35"
        strokeDasharray="3 5"
        strokeLinecap="round"
        fill="none"
        d="M235 177Q300 170 308 144C317 122 282 125 290 143C298 160 330 148 334 124"
      />
      <g transform="translate(11 9)">
        <g className="airmail">
          <path d="M300 100L366 77L344 118L328 108L317 115L317 106Z" fill="#fff8e9" />
          <path d="M317 106L366 77L325 109L317 115Z" fill="#a9a4e7" />
          <path d="M317 115L325 109L329 111Z" fill="#5e518e" />
          <path d="M325 109L366 77L344 118Z" fill="#e4deff" />
        </g>
      </g>
    </svg>
  );
}
