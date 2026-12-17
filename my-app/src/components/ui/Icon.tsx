import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

import { useTheme } from '@/theme';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export type IconProps = {
  name: IconName;
  size?: number;
  color?: string;
};

/**
 * Single choke point for iconography. Category icons come from the database as
 * slugs, so they are mapped here rather than in every card that renders one.
 */
export function Icon({ name, size = 20, color }: IconProps) {
  // Resolved at render rather than as a default parameter, so an icon with no
  // explicit colour follows the active theme.
  const { colors } = useTheme();
  return <Ionicons name={name} size={size} color={color ?? colors.textPrimary} />;
}

const CATEGORY_ICONS: Record<string, IconName> = {
  package: 'cube-outline',
  truck: 'bus-outline',
  sparkles: 'sparkles-outline',
  'hard-hat': 'construct-outline',
  leaf: 'leaf-outline',
  wrench: 'build-outline',
  zap: 'flash-outline',
  droplet: 'water-outline',
  'paint-roller': 'color-fill-outline',
  'shopping-bag': 'bag-handle-outline',
  car: 'car-outline',
  laptop: 'laptop-outline',
  graduation: 'school-outline',
  party: 'balloon-outline',
  home: 'home-outline',
  more: 'ellipsis-horizontal',
  briefcase: 'briefcase-outline',
};

export function categoryIcon(icon: string | null | undefined): IconName {
  if (!icon) return 'briefcase-outline';
  return CATEGORY_ICONS[icon] ?? 'briefcase-outline';
}
