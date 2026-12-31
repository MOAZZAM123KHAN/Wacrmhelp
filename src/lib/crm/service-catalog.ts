export interface ServiceCatalogSeedItem {
  slug: string;
  name: string;
  sort_order: number;
}

export const IS_MOTORS_SERVICE_CATEGORIES: readonly ServiceCatalogSeedItem[] = [
  { slug: 'periodic_car_service', name: 'Periodic Car Service', sort_order: 10 },
  { slug: 'general_mechanical_repairs', name: 'General Mechanical Repairs', sort_order: 20 },
  { slug: 'luxury_car_service', name: 'Luxury Car Service', sort_order: 30 },
  { slug: 'engine_repair', name: 'Engine Repair', sort_order: 40 },
  { slug: 'engine_diagnostics', name: 'Engine Diagnostics', sort_order: 50 },
  { slug: 'ac_repair_service', name: 'AC Repair & Service', sort_order: 60 },
  { slug: 'denting_painting', name: 'Denting & Painting', sort_order: 70 },
  { slug: 'car_detailing', name: 'Car Detailing', sort_order: 80 },
  { slug: 'ceramic_coating', name: 'Ceramic Coating', sort_order: 90 },
  { slug: 'paint_protection_film', name: 'Paint Protection Film', sort_order: 100 },
  { slug: 'wheel_alignment_balancing', name: 'Wheel Alignment & Balancing', sort_order: 110 },
  { slug: 'steering_suspension', name: 'Steering & Suspension', sort_order: 120 },
  { slug: 'electrical_repairs', name: 'Electrical Repairs', sort_order: 130 },
  { slug: 'battery_replacement', name: 'Battery Replacement', sort_order: 140 },
  { slug: 'brake_service', name: 'Brake Service', sort_order: 150 },
  { slug: 'transmission_repair', name: 'Transmission Repair', sort_order: 160 },
  { slug: 'car_wash', name: 'Car Wash', sort_order: 170 },
  { slug: 'accessories_fitting', name: 'Accessories Fitting', sort_order: 180 },
  { slug: 'pickup_drop', name: 'Pickup & Drop', sort_order: 190 },
  { slug: 'other_services', name: 'Other Services', sort_order: 200 },
] as const;
