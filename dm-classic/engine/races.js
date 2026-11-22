/** Membership from race metadata; card and race names are display-only. */
export function cardInFamily(card, family, races) {
  return !!card?.races?.some((id) => races?.[id]?.families?.includes(family));
}
