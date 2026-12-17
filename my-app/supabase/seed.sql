-- ============================================================================
-- ERRANDS — seed.sql
-- Categories are data, not constants baked into the app.
-- ============================================================================

insert into public.categories (slug, name, description, icon, color, sort_order) values
  ('delivery',      'Delivery',           'Parcels, documents and food runs',          'package',     '#8BE04E', 10),
  ('moving',        'Moving',             'House and office moves, heavy lifting',     'truck',       '#F5A524', 20),
  ('cleaning',      'Cleaning',           'Homes, offices and post-construction',      'sparkles',    '#38BDF8', 30),
  ('construction',  'Construction',       'Bricklaying, concrete, general site work',  'hard-hat',    '#F97316', 40),
  ('gardening',     'Gardening',          'Lawns, hedges, landscaping',                'leaf',        '#4ADE80', 50),
  ('repairs',       'Repairs',            'General handyman and fix-ups',              'wrench',      '#A78BFA', 60),
  ('electrical',    'Electrical',         'Wiring, fittings, faults',                  'zap',         '#FACC15', 70),
  ('plumbing',      'Plumbing',           'Pipes, taps, drains, geysers',              'droplet',     '#60A5FA', 80),
  ('painting',      'Painting',           'Interior and exterior painting',            'paint-roller','#FB7185', 90),
  ('shopping',      'Shopping',           'Groceries and market runs',                 'shopping-bag','#34D399', 100),
  ('transport',     'Transport',          'Rides, pickups and drop-offs',              'car',         '#22D3EE', 110),
  ('technology',    'Technology',         'Phones, computers, installations',          'laptop',      '#818CF8', 120),
  ('academic',      'Academic assistance','Tutoring, typing, research support',        'graduation',  '#C084FC', 130),
  ('events',        'Event assistance',   'Setup, ushering, catering support',         'party',       '#F472B6', 140),
  ('household',     'Household',          'Laundry, cooking, childminding',            'home',        '#FBBF24', 150),
  ('other',         'Other',              'Anything that does not fit elsewhere',      'more',        '#94A3B8', 999)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      icon = excluded.icon,
      color = excluded.color,
      sort_order = excluded.sort_order;
