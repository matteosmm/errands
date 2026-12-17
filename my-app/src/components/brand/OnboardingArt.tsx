import Svg, {
  Circle,
  Defs,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';

import { useTheme } from '@/theme';

/**
 * Original artwork for the onboarding slides.
 *
 * Drawn as SVG rather than shipped as photography: it stays crisp on every
 * screen density, recolours with the brand palette, weighs a few kilobytes
 * instead of megabytes on a Zambian data bundle, and carries no stock-image
 * licensing risk on a published app.
 */

const W = 320;
const H = 250;

type ArtProps = { width?: number; height?: number };

function Frame({ children, width = W, height = H }: ArtProps & { children: React.ReactNode }) {
  const { colors } = useTheme();
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${W} ${H}`}>
      <Defs>
        <LinearGradient id="limeFade" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={colors.limeBright} stopOpacity="1" />
          <Stop offset="1" stopColor={colors.limeDeep} stopOpacity="1" />
        </LinearGradient>
        <LinearGradient id="cardFade" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={colors.surfaceRaised} stopOpacity="1" />
          <Stop offset="1" stopColor={colors.surface} stopOpacity="1" />
        </LinearGradient>
      </Defs>
      {children}
    </Svg>
  );
}

const STAR =
  'M12 2.2l2.92 6.13 6.75.88-4.95 4.68 1.24 6.72L12 17.4l-5.96 3.21 1.24-6.72-4.95-4.68 6.75-.88z';

/* -------------------------------------------------------------------------- */
/* 1. Post an errand, receive applications                                     */
/* -------------------------------------------------------------------------- */

export function PostErrandArt(props: ArtProps) {
  const { colors } = useTheme();
  return (
    <Frame {...props}>
      {/* The posted errand card */}
      <Rect x="54" y="24" width="212" height="112" rx="18" fill="url(#cardFade)" stroke={colors.border} strokeWidth="1.5" />
      <Rect x="72" y="46" width="96" height="9" rx="4.5" fill={colors.textSecondary} opacity="0.85" />
      <Rect x="72" y="64" width="140" height="7" rx="3.5" fill={colors.textMuted} opacity="0.6" />
      <Rect x="72" y="78" width="112" height="7" rx="3.5" fill={colors.textMuted} opacity="0.45" />

      {/* Budget pill */}
      <Rect x="72" y="100" width="70" height="24" rx="12" fill={colors.limeSoft} />
      <SvgText x="107" y="116" fontSize="13" fontWeight="700" fill={colors.lime} textAnchor="middle">
        K650
      </SvgText>

      {/* Category tag */}
      <Rect x="150" y="100" width="62" height="24" rx="12" fill={colors.surfaceSunken} />
      <SvgText x="181" y="116" fontSize="11" fill={colors.textSecondary} textAnchor="middle">
        Moving
      </SvgText>

      {/* Applicants arriving */}
      {[
        { x: 78, delayFill: colors.lime },
        { x: 140, delayFill: colors.info },
        { x: 202, delayFill: colors.warning },
      ].map((a, i) => (
        <G key={a.x}>
          <Path
            d={`M${a.x + 20} 136 C ${a.x + 20} 160, ${a.x + 20} 168, ${a.x + 20} 178`}
            stroke={colors.borderStrong}
            strokeWidth="1.5"
            strokeDasharray="3 4"
            fill="none"
          />
          <Circle cx={a.x + 20} cy="198" r="20" fill={colors.surfaceRaised} stroke={a.delayFill} strokeWidth="2" />
          {/* simple avatar glyph */}
          <Circle cx={a.x + 20} cy="192" r="6.5" fill={a.delayFill} opacity="0.9" />
          <Path
            d={`M${a.x + 8} 210 a12 12 0 0 1 24 0 z`}
            fill={a.delayFill}
            opacity="0.9"
          />
          {i === 0 ? null : null}
        </G>
      ))}

      {/* Applicant counter */}
      <Circle cx="252" cy="180" r="17" fill="url(#limeFade)" />
      <SvgText x="252" y="186" fontSize="14" fontWeight="800" fill={colors.textInverse} textAnchor="middle">
        3
      </SvgText>
    </Frame>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Professionals win higher-value work                                      */
/* -------------------------------------------------------------------------- */

export function ProfessionalsArt(props: ArtProps) {
  const { colors } = useTheme();
  const bars = [
    { x: 60, h: 40, fill: colors.surfaceRaised },
    { x: 100, h: 62, fill: colors.borderStrong },
    { x: 140, h: 88, fill: colors.limeDeep },
    { x: 180, h: 118, fill: colors.lime },
    { x: 220, h: 150, fill: colors.limeBright },
  ];

  return (
    <Frame {...props}>
      {/* Earnings climbing */}
      {bars.map((b) => (
        <Rect key={b.x} x={b.x} y={196 - b.h} width="26" height={b.h} rx="8" fill={b.fill} />
      ))}
      <Path d="M46 200 H 264" stroke={colors.border} strokeWidth="1.5" />

      {/* Trend line */}
      <Path
        d="M73 158 L113 136 L153 110 L193 80 L233 48"
        stroke={colors.limeBright}
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="none"
        strokeDasharray="1 0"
        opacity="0.55"
      />

      {/* Verified professional badge */}
      <G>
        <Path
          d="M60 22 L92 32 L92 60 C92 76 78 88 60 94 C42 88 28 76 28 60 L28 32 Z"
          fill={colors.surfaceRaised}
          stroke={colors.lime}
          strokeWidth="2"
        />
        <Path
          d="M46 56 L56 66 L76 44"
          stroke={colors.lime}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </G>

      {/* High-value contract chip */}
      <Rect x="176" y="14" width="112" height="34" rx="17" fill={colors.surface} stroke={colors.borderStrong} strokeWidth="1.5" />
      <SvgText x="232" y="36" fontSize="15" fontWeight="800" fill={colors.lime} textAnchor="middle">
        K12,500
      </SvgText>

      {/* Briefcase */}
      <G>
        <Rect x="120" y="212" width="80" height="30" rx="8" fill={colors.surfaceRaised} stroke={colors.borderStrong} strokeWidth="1.5" />
        <Path d="M148 212 v-8 a4 4 0 0 1 4-4 h16 a4 4 0 0 1 4 4 v8" stroke={colors.textSecondary} strokeWidth="2.5" fill="none" />
        <Rect x="152" y="222" width="16" height="6" rx="3" fill={colors.lime} />
      </G>
    </Frame>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Work, earn and build a reputation                                        */
/* -------------------------------------------------------------------------- */

export function ReputationArt(props: ArtProps) {
  const { colors } = useTheme();
  return (
    <Frame {...props}>
      {/* Wallet */}
      <Rect x="52" y="96" width="216" height="112" rx="20" fill="url(#cardFade)" stroke={colors.border} strokeWidth="1.5" />
      <Rect x="52" y="128" width="216" height="16" fill={colors.surfaceSunken} opacity="0.9" />
      <Rect x="196" y="158" width="52" height="30" rx="10" fill={colors.limeSoft} />
      <Circle cx="212" cy="173" r="9" fill={colors.lime} opacity="0.9" />
      <Circle cx="228" cy="173" r="9" fill={colors.limeBright} opacity="0.6" />

      <SvgText x="76" y="180" fontSize="24" fontWeight="800" fill={colors.textPrimary}>
        K4,850
      </SvgText>
      <SvgText x="76" y="198" fontSize="11" fill={colors.textMuted}>
        Earned this month
      </SvgText>

      {/* Rating */}
      <G>
        <Rect x="76" y="22" width="168" height="52" rx="18" fill={colors.surface} stroke={colors.borderStrong} strokeWidth="1.5" />
        {[0, 1, 2, 3, 4].map((i) => (
          <G key={i} transform={`translate(${90 + i * 24}, 34) scale(1.05)`}>
            <Path d={STAR} fill={i === 4 ? colors.borderStrong : colors.star} />
          </G>
        ))}
        <SvgText x="228" y="58" fontSize="13" fontWeight="700" fill={colors.textSecondary} textAnchor="end">
          4.9
        </SvgText>
      </G>

      {/* Rising coins */}
      {[
        { cx: 268, cy: 92, r: 11, o: 0.9 },
        { cx: 286, cy: 66, r: 8, o: 0.6 },
        { cx: 298, cy: 44, r: 6, o: 0.35 },
      ].map((c) => (
        <Circle key={c.cx} cx={c.cx} cy={c.cy} r={c.r} fill={colors.lime} opacity={c.o} />
      ))}
    </Frame>
  );
}
