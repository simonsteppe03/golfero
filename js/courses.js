// Ingebouwde banen.
// Bron Cleydael: officiële scorekaart van de club (2024),
// https://cleydael.be/wp-content/uploads/2024/06/scorecard-1_page-0001.jpg
// `length` = gele tee (meter). `tees` bevat alle tees van de kaart.
// `si` = slagindex (één rij voor heren en dames).
// Locatie = clubhuis (OpenStreetMap, © OpenStreetMap-bijdragers).

const T = (white, yellow, blue, red) => ({ white, yellow, blue, red });

export const BUILTIN_COURSES = [
  {
    id: 'cleydael',
    name: 'Cleydael',
    location: { lat: 51.13914, lon: 4.36377 },
    holes: [
      { n: 1,  par: 5, si: 10, length: 430, tees: T(465, 430, 394, 383) },
      { n: 2,  par: 4, si: 6,  length: 357, tees: T(370, 357, 341, 320) },
      { n: 3,  par: 3, si: 14, length: 155, tees: T(165, 155, 130, 122) },
      { n: 4,  par: 4, si: 16, length: 274, tees: T(280, 274, 257, 218) },
      { n: 5,  par: 4, si: 2,  length: 344, tees: T(383, 344, 307, 294) },
      { n: 6,  par: 5, si: 8,  length: 452, tees: T(471, 452, 424, 388) },
      { n: 7,  par: 4, si: 4,  length: 337, tees: T(381, 337, 326, 298) },
      { n: 8,  par: 4, si: 12, length: 344, tees: T(356, 344, 327, 271) },
      { n: 9,  par: 3, si: 18, length: 126, tees: T(132, 126, 126, 124) },
      { n: 10, par: 4, si: 17, length: 292, tees: T(303, 292, 262, 233) },
      { n: 11, par: 4, si: 3,  length: 383, tees: T(382, 383, 345, 300) },
      { n: 12, par: 5, si: 11, length: 426, tees: T(435, 426, 401, 372) },
      { n: 13, par: 4, si: 13, length: 253, tees: T(289, 253, 224, 217) },
      { n: 14, par: 3, si: 15, length: 132, tees: T(140, 132, 121, 116) },
      { n: 15, par: 4, si: 1,  length: 404, tees: T(405, 404, 365, 329) },
      { n: 16, par: 3, si: 5,  length: 197, tees: T(209, 197, 183, 135) },
      { n: 17, par: 5, si: 9,  length: 441, tees: T(491, 441, 390, 367) },
      { n: 18, par: 4, si: 7,  length: 338, tees: T(359, 338, 321, 319) },
    ],
  },
];
