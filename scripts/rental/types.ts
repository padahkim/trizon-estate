export interface Money {
  raw: string;
  yen: number | null;
}

export interface StationAccess {
  raw: string;
  line: string | null;
  station: string | null;
  walkMinutes: number | null;
}

export interface RentalRow {
  id: string; // jnc_ followed by 12 digits
  sourceIds: string[]; // 12-digit bc values from the same row
  building: string;
  address: string;
  kind: string;
  floor: string;
  layout: string;
  areaM2: number;
  access: StationAccess[];
  ageRaw: string;
  storiesRaw: string;
  rent: Money;
  fee: Money;
  deposit: Money;
  keyMoney: Money;
  detailUrl: string;
}
