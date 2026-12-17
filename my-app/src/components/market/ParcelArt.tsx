import Svg, { G, Path, Polygon } from 'react-native-svg';

type BoxProps = { cx: number; top: number; w: number; h: number };

/**
 * One isometric carton: a lit top, a mid-tone left face and a shaded right
 * face, with a band of tape across the lid and down the front.
 */
function Box({ cx, top, w, h }: BoxProps) {
  const hw = w / 2;
  const t = hw * 0.55;
  const A = [cx, top];
  const B = [cx + hw, top + t];
  const C = [cx, top + 2 * t];
  const D = [cx - hw, top + t];
  const pts = (...p: number[][]) => p.map(([x, y]) => `${x},${y}`).join(' ');
  const Bd = [B[0], B[1] + h];
  const Cd = [C[0], C[1] + h];
  const Dd = [D[0], D[1] + h];
  const tape = Math.max(2, hw * 0.16);

  return (
    <G>
      <Polygon points={pts(D, C, Cd, Dd)} fill="#F08A24" />
      <Polygon points={pts(C, B, Bd, Cd)} fill="#D9701A" />
      <Polygon points={pts(A, B, C, D)} fill="#FBB15A" />
      {/* Tape across the lid and down the front face. */}
      <Path
        d={`M ${(A[0] + D[0]) / 2} ${(A[1] + D[1]) / 2} L ${(B[0] + C[0]) / 2} ${(B[1] + C[1]) / 2} L ${(B[0] + C[0]) / 2} ${(B[1] + C[1]) / 2 + h}`}
        stroke="#FFE2B8"
        strokeWidth={tape}
        strokeLinejoin="round"
        fill="none"
        opacity={0.8}
      />
    </G>
  );
}

/**
 * A small stack of parcels — the "goods on their way" picture on order and
 * store cards. Drawn, not bundled as an image, so it is crisp at any density
 * and costs a few hundred bytes instead of a PNG download.
 */
export function ParcelArt({ size = 64 }: { size?: number }) {
  return (
    <Svg width={size} height={size * 0.9} viewBox="0 0 100 90" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Box cx={30} top={40} w={42} h={24} />
      <Box cx={68} top={44} w={40} h={22} />
      <Box cx={50} top={10} w={40} h={24} />
    </Svg>
  );
}
