// Only organizations independently linked by a non-social official source belong here.
// Never add arbitrary user-submitted handles or broad hashtag/location feeds.
export type SocialSource = {
  id: string;
  destination: string;
  place: string;
  organization: string;
  officialUrl: string;
  verifiedAt: string;
  instagram?: string;
  facebook?: string;
  hashtags: string[];
  locationNames: string[];
};
export const socialSources: SocialSource[] = [
  {
    id: 'kyoto-tourism',
    destination: 'Kyoto',
    place: 'Kyoto',
    organization: 'Kyoto tourism organizations',
    officialUrl: 'https://kyoto.travel/en/',
    verifiedAt: '2026-12-06',
    instagram: 'visit_kyoto',
    facebook: 'kyokanko',
    hashtags: ['visitkyoto', 'kyoto'],
    locationNames: ['Kyoto', '京都'],
  },
];
export const facebookVerification =
  'https://kyoto.travel/en/travel-inspiration/introducing-our-domestic-official-website-social-media-pages/';
