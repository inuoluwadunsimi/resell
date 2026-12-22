const LEFT = 'M10 0H58V80H10A10 10 0 0 1 0 70V50A10 10 0 0 0 0 30V10A10 10 0 0 1 10 0Z';
const RIGHT = 'M62 0H110A10 10 0 0 1 120 10V30A10 10 0 0 0 120 50V70A10 10 0 0 1 110 80H62Z';
const TILT = 'translate(6 -6) rotate(9 62 80)';
const WORD =
  'M74 0V-688H670Q747 -688 798.5 -656.0Q850 -624 876.0 -572.0Q902 -520 902 -460Q902 -391 871.5 -337.5Q841 -284 782 -252L918 0H639L535 -215H321V0ZM321 -386H583Q611 -386 630.0 -403.5Q649 -421 649 -452Q649 -473 640.0 -487.5Q631 -502 616.5 -509.5Q602 -517 583 -517H321ZM1007.0 0V-688H1742.0V-517H1255.0V-428H1675.0V-266H1255.0V-171H1750.0V0ZM2251.0 12Q2162.0 12 2085.0 1.5Q2008.0 -9 1950.0 -34.5Q1892.0 -60 1859.0 -105.5Q1826.0 -151 1826.0 -220Q1826.0 -222 1826.0 -225.5Q1826.0 -229 1827.0 -233H2068.0Q2067.0 -229 2067.0 -225.5Q2067.0 -222 2067.0 -219Q2067.0 -189 2087.0 -173.0Q2107.0 -157 2143.0 -151.5Q2179.0 -146 2226.0 -146Q2245.0 -146 2265.5 -146.5Q2286.0 -147 2305.5 -149.5Q2325.0 -152 2340.5 -157.0Q2356.0 -162 2365.5 -170.5Q2375.0 -179 2375.0 -192Q2375.0 -210 2352.5 -220.0Q2330.0 -230 2291.5 -235.5Q2253.0 -241 2205.5 -246.0Q2158.0 -251 2107.0 -259.0Q2056.0 -267 2008.5 -281.5Q1961.0 -296 1922.5 -321.0Q1884.0 -346 1861.5 -385.0Q1839.0 -424 1839.0 -480Q1839.0 -540 1870.5 -582.0Q1902.0 -624 1956.0 -650.0Q2010.0 -676 2080.0 -688.0Q2150.0 -700 2226.0 -700Q2304.0 -700 2372.5 -688.5Q2441.0 -677 2493.5 -652.0Q2546.0 -627 2576.0 -586.5Q2606.0 -546 2606.0 -488V-476H2367.0V-480Q2367.0 -500 2354.0 -515.5Q2341.0 -531 2312.0 -540.5Q2283.0 -550 2236.0 -550Q2188.0 -550 2156.0 -544.0Q2124.0 -538 2108.5 -527.5Q2093.0 -517 2093.0 -505Q2093.0 -487 2115.5 -477.0Q2138.0 -467 2176.5 -461.5Q2215.0 -456 2262.5 -451.0Q2310.0 -446 2361.0 -438.5Q2412.0 -431 2459.5 -417.5Q2507.0 -404 2545.5 -380.0Q2584.0 -356 2606.5 -319.0Q2629.0 -282 2629.0 -228Q2629.0 -143 2579.5 -90.0Q2530.0 -37 2444.5 -12.5Q2359.0 12 2251.0 12ZM2729.0 0V-688H3464.0V-517H2977.0V-428H3397.0V-266H2977.0V-171H3472.0V0ZM3579.0 0V-688H3826.0V-189H4272.0V0ZM4355.0 0V-688H4602.0V-189H5048.0V0Z';
const WORD_T = 'translate(157.18 64) scale(0.06997)';

/**
 * The handoff mark (two ticket halves, the right one tilted as it's passed on),
 * optionally with the RESELL wordmark. Ink follows `currentColor`; the handoff
 * half is pulse unless `tone="mono"`.
 */
export function Logo({
  variant = 'lockup',
  size = 28,
  tone = 'brand',
  label = 'Resell',
  className = '',
}: {
  variant?: 'lockup' | 'mark';
  size?: number;
  tone?: 'brand' | 'mono';
  label?: string;
  className?: string;
}) {
  return (
    <svg
      viewBox={variant === 'mark' ? '-2 -7.02 140.36 90.65' : '-2 -7.02 514.39 90.65'}
      height={size}
      className={`block w-auto shrink-0 ${className}`}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <path d={LEFT} fill="currentColor" />
      <path d={RIGHT} transform={TILT} fill={tone === 'mono' ? 'currentColor' : 'var(--pulse)'} />
      {variant === 'mark' ? null : <path d={WORD} transform={WORD_T} fill="currentColor" />}
    </svg>
  );
}
