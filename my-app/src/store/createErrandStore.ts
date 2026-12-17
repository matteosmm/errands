import { create } from 'zustand';

import type { CreateErrandInput, PlaceSelection } from '@/types/models';

export const CREATE_STEPS = ['what', 'where', 'budget', 'photos', 'review'] as const;
export type CreateStep = (typeof CREATE_STEPS)[number];

type CreateErrandState = CreateErrandInput & {
  step: CreateStep;

  setField: <K extends keyof CreateErrandInput>(key: K, value: CreateErrandInput[K]) => void;
  setPlace: (place: PlaceSelection | null) => void;
  addImages: (uris: string[]) => void;
  removeImage: (uri: string) => void;
  goToStep: (step: CreateStep) => void;
  next: () => void;
  back: () => void;
  reset: () => void;

  /** Per-step validation used to gate the Continue button. */
  errorsFor: (step: CreateStep) => string[];
  canContinue: (step: CreateStep) => boolean;
};

const MAX_IMAGES = 6;

const initialState: CreateErrandInput & { step: CreateStep } = {
  step: 'what',
  title: '',
  description: '',
  categoryId: null,
  budgetAmount: null,
  budgetMin: null,
  budgetMax: null,
  place: null,
  preferredDate: null,
  preferredTime: null,
  isUrgent: false,
  imageUris: [],
  jobType: 'errand',
  requiredQualifications: '',
  minExperienceYears: null,
  requiresCv: true,
  requiresVerifiedWorker: false,
};

export const useCreateErrandStore = create<CreateErrandState>((set, get) => ({
  ...initialState,

  setField(key, value) {
    set({ [key]: value } as unknown as Partial<CreateErrandState>);
  },

  setPlace(place) {
    set({ place });
  },

  addImages(uris) {
    const existing = get().imageUris;
    const merged = [...existing];
    for (const uri of uris) {
      if (merged.length >= MAX_IMAGES) break;
      if (!merged.includes(uri)) merged.push(uri);
    }
    set({ imageUris: merged });
  },

  removeImage(uri) {
    set({ imageUris: get().imageUris.filter((item) => item !== uri) });
  },

  goToStep(step) {
    set({ step });
  },

  next() {
    const index = CREATE_STEPS.indexOf(get().step);
    const nextStep = CREATE_STEPS[Math.min(index + 1, CREATE_STEPS.length - 1)];
    if (nextStep) set({ step: nextStep });
  },

  back() {
    const index = CREATE_STEPS.indexOf(get().step);
    const previous = CREATE_STEPS[Math.max(index - 1, 0)];
    if (previous) set({ step: previous });
  },

  reset() {
    set({ ...initialState });
  },

  errorsFor(step) {
    const state = get();
    const errors: string[] = [];

    switch (step) {
      case 'what':
        if (state.title.trim().length < 3) errors.push('Add a title of at least 3 characters.');
        if (state.description.trim().length < 10) {
          errors.push('Describe the errand in at least 10 characters.');
        }
        if (!state.categoryId) errors.push('Choose a category.');
        if (state.jobType === 'professional') {
          if (state.requiredQualifications.trim().length < 3) {
            errors.push('Say which qualifications the job needs.');
          }
          if (state.minExperienceYears != null && (state.minExperienceYears < 0 || state.minExperienceYears > 50)) {
            errors.push('Experience must be between 0 and 50 years.');
          }
        }
        break;
      case 'where':
        if (!state.place) errors.push('Pick where the errand happens.');
        break;
      case 'budget': {
        const { budgetAmount, budgetMin, budgetMax } = state;
        if (budgetAmount == null && budgetMin == null && budgetMax == null) {
          errors.push('Set a budget or a range.');
        }
        if (budgetAmount != null && budgetAmount <= 0) errors.push('Budget must be more than zero.');
        if (budgetMin != null && budgetMax != null && budgetMax < budgetMin) {
          errors.push('The maximum must be higher than the minimum.');
        }
        break;
      }
      case 'photos':
      case 'review':
        break;
    }

    return errors;
  },

  canContinue(step) {
    return get().errorsFor(step).length === 0;
  },
}));
