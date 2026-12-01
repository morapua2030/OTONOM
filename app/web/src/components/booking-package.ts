import { createContext } from 'react';

/**
 * R9 (B3): on the Contact page the package is chosen ONCE, at the top (ContactBooking), and the booking form under it
 * submits that choice instead of asking again. ContactBooking provides it; BookingForm reads it. Outside a provider
 * (the simulator) the form keeps its own package question. The stored booking keeps exactly the same shape.
 */
export type PickedPackage = {
  /** A package id, 'unsure', or '' when nothing is chosen yet. */
  pkg: string;
  /** Moves focus to the package choice at the top (used when the form is sent without a package). */
  focusPicker: () => void;
};

export const BookingPackageContext = createContext<PickedPackage | null>(null);
