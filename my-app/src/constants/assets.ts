/**
 * Central asset registry.
 *
 * Screens import from here rather than reaching into `assets/` with relative
 * `require` calls, so swapping artwork is a one-line change and a missing file
 * fails at build time in exactly one place.
 *
 * Drop new artwork in `assets/` and add it below.
 */
export const assets = {
  /** Smart Market hero card background. */
  smartMarket: require('../../assets/smart market image.jpg'),

  /** Chapa Express laundry photography. */
  chapaLaundry: require('../../assets/9b8036b6-6148-484c-830c-c6cf42c807c7.png'),

  /** Hero photography: worker carrying a brick. First onboarding slide. */
  heroWorker: require('../../assets/images/hero-worker.png'),

  /**
   * Home hero background: a phone showing a map pin outside a shop. Portrait,
   * 896×1344, with the pin at roughly (69%, 55%) — see HOME_HERO_FOCUS.
   */
  homeHero: require('../../assets/erand.jpg'),

  /** Onboarding: client at a desk organising work. */
  onboardingPost: require('../../assets/onboarding_img2.jpg'),

  /** Onboarding: site professional in hard hat reviewing plans on a tablet. */
  onboardingProfessional: require('../../assets/onboarding_img.jpg'),

  // Feature cards
  deliverParcel: require('../../assets/deliver parcel.jpg'),
  chapaexpress: require('../../assets/chapaexpress.png'),
  professionalJobs: require('../../assets/professional jobs.jpg'),
  smartMarketImage: require('../../assets/smart_market.jpg'),
  myJobs: require('../../assets/my jobs.jpg'),
  wallet: require('../../assets/wallet.jpg'),

  appIcon: require('../../assets/icon.png'),
  splashIcon: require('../../assets/splash-icon.png'),
} as const;

export type AssetKey = keyof typeof assets;
