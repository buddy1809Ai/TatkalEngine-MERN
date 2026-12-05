/**
 * Rich, diverse multilingual fallback dataset used cleanly when TMDB_API_KEY
 * is unconfigured or TMDB is unreachable/offline. Never blocks core booking flows.
 */

const DEMO_CINEMAS = [
  {
    slug: "pvr-empress-mall-nagpur",
    name: "PVR Empress Mall, Nagpur",
    brand: "PVR",
    city: "Nagpur",
    areaAddress: "Empress City Mall, Near Gandhi Sagar, Nagpur",
    distanceKm: 3.4,
    supportedFormats: ["2D", "3D", "4DX"],
    amenities: ["4K Laser", "Dolby Atmos", "Recliner Row", "Gourmet Counter"],
    isDemoRecord: true
  },
  {
    slug: "inox-metro-sitabuldi-nagpur",
    name: "INOX Metro, Nagpur",
    brand: "INOX",
    city: "Nagpur",
    areaAddress: "Sitabuldi Main Road, Nagpur",
    distanceKm: 4.8,
    supportedFormats: ["2D", "3D"],
    amenities: ["4K Projection", "Dolby 7.1", "Wheelchair Access"],
    isDemoRecord: true
  },
  {
    slug: "cinepolis-vr-mall-nagpur",
    name: "Cinepolis VR Mall, Nagpur",
    brand: "Cinepolis",
    city: "Nagpur",
    areaAddress: "Medical Square, Rambagh Road, Nagpur",
    distanceKm: 6.1,
    supportedFormats: ["2D", "3D", "IMAX"],
    amenities: ["IMAX Laser", "Dolby Atmos", "Lounge Seating"],
    isDemoRecord: true
  },
  {
    slug: "moviemax-eternity-nagpur",
    name: "MovieMax Eternity Mall, Nagpur",
    brand: "MovieMax",
    city: "Nagpur",
    areaAddress: "Variety Square, Sitabuldi, Nagpur",
    distanceKm: 4.2,
    supportedFormats: ["2D", "3D"],
    amenities: ["4K Screen", "Couple Recliners"],
    isDemoRecord: true
  },
  {
    slug: "pvr-icon-phoenix-mumbai",
    name: "PVR ICON Phoenix Palladium, Mumbai",
    brand: "PVR",
    city: "Mumbai",
    areaAddress: "Lower Parel, Mumbai",
    distanceKm: 5.2,
    supportedFormats: ["2D", "3D", "IMAX", "4DX"],
    amenities: ["IMAX with Laser", "Dolby Atmos", "Director's Cut"],
    isDemoRecord: true
  },
  {
    slug: "inox-laserplex-pune",
    name: "INOX Laserplex Bund Garden, Pune",
    brand: "INOX",
    city: "Pune",
    areaAddress: "Bund Garden Road, Pune",
    distanceKm: 4.9,
    supportedFormats: ["2D", "3D", "IMAX"],
    amenities: ["Dual 4K Laser", "Dolby Atmos"],
    isDemoRecord: true
  }
];

const DEMO_FALLBACK_MOVIES = [
  {
    externalMovieId: "fallback-pushpa-2",
    slug: "pushpa-2-the-rule",
    title: "Pushpa 2: The Rule",
    tagline: "The rule expands across borders.",
    overview:
      "Pushpa Raj returns with higher stakes and fierce rivalries as he defends his syndicate empire against ruthless adversaries across regional and international waters.",
    releaseDate: "2025-12-05",
    releaseYear: 2025,
    runtimeMinutes: 164,
    durationLabel: "2h 44m",
    rating: 8.5,
    voteCountLabel: "48K",
    genres: ["Action", "Thriller", "Drama"],
    language: "Hindi",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR", "TOP_RATED"],
    isFeatured: true,
    palette: ["#7F1D1D", "#C2410C", "#F59E0B"],
    symbol: "crown",
    trailerUrl: "https://www.youtube.com/results?search_query=Pushpa+2+The+Rule+Official+Trailer",
    cast: [
      { name: "Allu Arjun", role: "Pushpa Raj" },
      { name: "Rashmika Mandanna", role: "Srivalli" },
      { name: "Fahadh Faasil", role: "Bhanwar Singh Shekhawat" }
    ]
  },
  {
    externalMovieId: "fallback-kalki-2898-ad",
    slug: "kalki-2898-ad",
    title: "Kalki 2898 AD",
    tagline: "When the world falls into darkness, a prophesied force awakens.",
    overview:
      "Set in the futuristic desert citadel of Kashi in 2898 AD, a mercenary, a sacred rebel group, and an immortal warrior collide over destiny's final hope.",
    releaseDate: "2025-06-27",
    releaseYear: 2025,
    runtimeMinutes: 181,
    durationLabel: "3h 01m",
    rating: 8.3,
    voteCountLabel: "62K",
    genres: ["Sci-Fi", "Action", "Mythology"],
    language: "Telugu",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR", "TOP_RATED"],
    isFeatured: true,
    palette: ["#1E1B4B", "#4338CA", "#F5B82E"],
    symbol: "chakra",
    trailerUrl: "https://www.youtube.com/results?search_query=Kalki+2898+AD+Official+Trailer",
    cast: [
      { name: "Prabhas", role: "Bhairava" },
      { name: "Amitabh Bachchan", role: "Ashwatthama" },
      { name: "Deepika Padukone", role: "SUM-80" }
    ]
  },
  {
    externalMovieId: "fallback-deadpool-wolverine",
    slug: "deadpool-and-wolverine",
    title: "Deadpool & Wolverine",
    tagline: "Come together for one chaotic multiversal rescue mission.",
    overview:
      "A wisecracking antihero teams up with a reluctant clawed mutant in a kinetic timeline-hopping adventure filled with sharp humour and high-octane spectacle.",
    releaseDate: "2025-07-26",
    releaseYear: 2025,
    runtimeMinutes: 128,
    durationLabel: "2h 08m",
    rating: 8.1,
    voteCountLabel: "54K",
    genres: ["Action", "Comedy", "Sci-Fi"],
    language: "English",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR"],
    isFeatured: false,
    palette: ["#991B1B", "#DC2626", "#FACC15"],
    symbol: "blades",
    trailerUrl: "https://www.youtube.com/results?search_query=Deadpool+and+Wolverine+Official+Trailer",
    cast: [
      { name: "Ryan Reynolds", role: "Wade Wilson" },
      { name: "Hugh Jackman", role: "Logan" }
    ]
  },
  {
    externalMovieId: "fallback-stree-2",
    slug: "stree-2",
    title: "Stree 2",
    tagline: "The terror of Chanderi takes a darker supernatural twist.",
    overview:
      "Bicky and his friends reunite when a mysterious headless spectre abducts villagers from Chanderi, forcing the town to summon an unexpected protector.",
    releaseDate: "2025-08-15",
    releaseYear: 2025,
    runtimeMinutes: 147,
    durationLabel: "2h 27m",
    rating: 7.9,
    voteCountLabel: "41K",
    genres: ["Horror", "Comedy"],
    language: "Hindi",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR"],
    isFeatured: true,
    palette: ["#311042", "#6D28D9", "#EC4899"],
    symbol: "lantern",
    trailerUrl: "https://www.youtube.com/results?search_query=Stree+2+Official+Trailer",
    cast: [
      { name: "Rajkummar Rao", role: "Vicky" },
      { name: "Shraddha Kapoor", role: "Mystery Woman" },
      { name: "Pankaj Tripathi", role: "Rudra" }
    ]
  },
  {
    externalMovieId: "fallback-inside-out-2",
    slug: "inside-out-2",
    title: "Inside Out 2",
    tagline: "Make room for new emotions in Headquarters.",
    overview:
      "As Riley enters teenage high school life, Headquarters undergoes sudden demolition to accommodate Anxiety, Envy, Ennui, and Embarrassment.",
    releaseDate: "2025-06-14",
    releaseYear: 2025,
    runtimeMinutes: 96,
    durationLabel: "1h 36m",
    rating: 8.6,
    voteCountLabel: "39K",
    genres: ["Animation", "Family", "Comedy"],
    language: "English",
    certification: "U",
    categories: ["NOW_SHOWING", "POPULAR", "TOP_RATED"],
    isFeatured: false,
    palette: ["#1D4ED8", "#7C3AED", "#F97316"],
    symbol: "orbs",
    trailerUrl: "https://www.youtube.com/results?search_query=Inside+Out+2+Official+Trailer",
    cast: [
      { name: "Amy Poehler", role: "Joy (Voice)" },
      { name: "Maya Hawke", role: "Anxiety (Voice)" }
    ]
  },
  {
    externalMovieId: "fallback-chhaava",
    slug: "chhaava",
    title: "Chhaava",
    tagline: "Courage forged in the Sahyadris.",
    overview:
      "A grand historical drama chronicling the extraordinary valour, military strategy, and enduring spirit of Chhatrapati Sambhaji Maharaj.",
    releaseDate: "2026-02-14",
    releaseYear: 2026,
    runtimeMinutes: 161,
    durationLabel: "2h 41m",
    rating: 8.7,
    voteCountLabel: "51K",
    genres: ["History", "Action", "Drama"],
    language: "Hindi",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR", "TOP_RATED"],
    isFeatured: true,
    palette: ["#7C2D12", "#B45309", "#F59E0B"],
    symbol: "fort",
    trailerUrl: "https://www.youtube.com/results?search_query=Chhaava+Official+Trailer",
    cast: [
      { name: "Vicky Kaushal", role: "Sambhaji Maharaj" },
      { name: "Rashmika Mandanna", role: "Yesubai" }
    ]
  },
  {
    externalMovieId: "fallback-phullwanti",
    slug: "phullwanti",
    title: "Phullwanti",
    tagline: "Grace, art, and intellectual pride collide in Peshwai Pune.",
    overview:
      "An acclaimed classical dancer challenges the scholarly hierarchy of Pune's royal court, sparking an unforgettable battle of artistry and wit.",
    releaseDate: "2025-10-11",
    releaseYear: 2025,
    runtimeMinutes: 134,
    durationLabel: "2h 14m",
    rating: 8.2,
    voteCountLabel: "19K",
    genres: ["Drama", "Music", "History"],
    language: "Marathi",
    certification: "U",
    categories: ["NOW_SHOWING", "TOP_RATED"],
    isFeatured: false,
    palette: ["#581C87", "#9333EA", "#FBBF24"],
    symbol: "lotus",
    trailerUrl: "https://www.youtube.com/results?search_query=Phullwanti+Marathi+Movie+Trailer",
    cast: [
      { name: "Prajakta Mali", role: "Phullwanti" },
      { name: "Gashmeer Mahajani", role: "Shastri Buwa" }
    ]
  },
  {
    externalMovieId: "fallback-amaran",
    slug: "amaran",
    title: "Amaran",
    tagline: "An inspiring story of devotion, bravery, and duty.",
    overview:
      "Based on true biographical accounts, Major Mukund Varadarajan leads high-altitude counter-insurgency missions while balancing his heartfelt family bond.",
    releaseDate: "2025-10-31",
    releaseYear: 2025,
    runtimeMinutes: 169,
    durationLabel: "2h 49m",
    rating: 8.4,
    voteCountLabel: "36K",
    genres: ["Biography", "Action", "Drama"],
    language: "Tamil",
    certification: "UA",
    categories: ["NOW_SHOWING", "TOP_RATED"],
    isFeatured: false,
    palette: ["#064E3B", "#047857", "#34D399"],
    symbol: "medal",
    trailerUrl: "https://www.youtube.com/results?search_query=Amaran+Official+Trailer",
    cast: [
      { name: "Sivakarthikeyan", role: "Major Mukund" },
      { name: "Sai Pallavi", role: "Indhu Rebecca Varghese" }
    ]
  },
  {
    externalMovieId: "fallback-manjummel-boys",
    slug: "manjummel-boys",
    title: "Manjummel Boys",
    tagline: "Deep below the mist, friendship becomes a lifeline.",
    overview:
      "When one member of a tight-knit Kerala group falls into an uncharted cavern at Guna Caves, his friends refuse to leave anyone behind.",
    releaseDate: "2025-02-22",
    releaseYear: 2025,
    runtimeMinutes: 135,
    durationLabel: "2h 15m",
    rating: 8.5,
    voteCountLabel: "33K",
    genres: ["Adventure", "Thriller", "Drama"],
    language: "Malayalam",
    certification: "U",
    categories: ["NOW_SHOWING", "TOP_RATED"],
    isFeatured: false,
    palette: ["#0F172A", "#0D9488", "#2DD4BF"],
    symbol: "rope",
    trailerUrl: "https://www.youtube.com/results?search_query=Manjummel+Boys+Official+Trailer",
    cast: [
      { name: "Soubin Shahir", role: "Siju David" },
      { name: "Sreenath Bhasi", role: "Subhash" }
    ]
  },
  {
    externalMovieId: "fallback-kantara-chapter-1",
    slug: "kantara-chapter-1",
    title: "Kantara: A Legend Chapter-1",
    tagline: "Ancient folklore awakens before the storm.",
    overview:
      "Returning to the Kadamba era, the prequel traces the mystical origin of the sacred guardian spirits along coastal Karnataka's dense forests.",
    releaseDate: "2026-10-02",
    releaseYear: 2026,
    runtimeMinutes: 158,
    durationLabel: "2h 38m",
    rating: 8.6,
    voteCountLabel: "44K",
    genres: ["Action", "Mystery", "Drama"],
    language: "Kannada",
    certification: "UA",
    categories: ["UPCOMING", "POPULAR"],
    isFeatured: false,
    palette: ["#451A03", "#B45309", "#EF4444"],
    symbol: "flame",
    trailerUrl: "https://www.youtube.com/results?search_query=Kantara+Chapter+1+Teaser",
    cast: [{ name: "Rishab Shetty", role: "Kantara Guardian" }]
  },
  {
    externalMovieId: "fallback-devara-part-1",
    slug: "devara-part-1",
    title: "Devara: Part 1",
    tagline: "Fear rules the tides when the coast awakens.",
    overview:
      "An intense coastal action drama following the fierce legacy of Devara across the forgotten Red Sea villages of Andhra's shoreline.",
    releaseDate: "2025-09-27",
    releaseYear: 2025,
    runtimeMinutes: 176,
    durationLabel: "2h 56m",
    rating: 7.7,
    voteCountLabel: "31K",
    genres: ["Action", "Drama"],
    language: "Telugu",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR"],
    isFeatured: false,
    palette: ["#0C4A6E", "#0284C7", "#E11D48"],
    symbol: "wave",
    trailerUrl: "https://www.youtube.com/results?search_query=Devara+Official+Trailer",
    cast: [
      { name: "Jr NTR", role: "Devara / Vara" },
      { name: "Saif Ali Khan", role: "Bhaira" }
    ]
  },
  {
    externalMovieId: "fallback-bhool-bhulaiyaa-3",
    slug: "bhool-bhulaiyaa-3",
    title: "Bhool Bhulaiyaa 3",
    tagline: "The doors of the haunted haveli creak open once more.",
    overview:
      "Rooh Baba steps into a labyrinth of royal secrets and twin apparitions inside Raktaghat palace for a spooky comedy rollercoaster.",
    releaseDate: "2025-11-01",
    releaseYear: 2025,
    runtimeMinutes: 158,
    durationLabel: "2h 38m",
    rating: 7.6,
    voteCountLabel: "29K",
    genres: ["Horror", "Comedy", "Mystery"],
    language: "Hindi",
    certification: "UA",
    categories: ["NOW_SHOWING", "POPULAR"],
    isFeatured: false,
    palette: ["#3B0764", "#7E22CE", "#F59E0B"],
    symbol: "palace",
    trailerUrl: "https://www.youtube.com/results?search_query=Bhool+Bhulaiyaa+3+Official+Trailer",
    cast: [
      { name: "Kartik Aaryan", role: "Rooh Baba" },
      { name: "Vidya Balan", role: "Mallika" }
    ]
  },
  {
    externalMovieId: "fallback-dune-part-two",
    slug: "dune-part-two",
    title: "Dune: Part Two",
    tagline: "Long live the fighters of Arrakis.",
    overview:
      "Paul Atreides unites with Chani and the Fremen as he walks a prophetic desert path toward vengeance and galaxy-spanning upheaval.",
    releaseDate: "2025-03-01",
    releaseYear: 2025,
    runtimeMinutes: 166,
    durationLabel: "2h 46m",
    rating: 8.8,
    voteCountLabel: "75K",
    genres: ["Sci-Fi", "Adventure", "Drama"],
    language: "English",
    certification: "UA",
    categories: ["NOW_SHOWING", "TOP_RATED"],
    isFeatured: false,
    palette: ["#78350F", "#D97706", "#FDE68A"],
    symbol: "sun",
    trailerUrl: "https://www.youtube.com/results?search_query=Dune+Part+Two+Official+Trailer",
    cast: [
      { name: "Timothee Chalamet", role: "Paul Atreides" },
      { name: "Zendaya", role: "Chani" }
    ]
  },
  {
    externalMovieId: "fallback-aavesham",
    slug: "aavesham",
    title: "Aavesham",
    tagline: "College drama meets Bengaluru's most eccentric gangster.",
    overview:
      "Three engineering freshmen in Bengaluru befriend an unforgettable local boss, turning campus rivalry into nonstop high-energy mayhem.",
    releaseDate: "2025-04-11",
    releaseYear: 2025,
    runtimeMinutes: 158,
    durationLabel: "2h 38m",
    rating: 8.4,
    voteCountLabel: "28K",
    genres: ["Action", "Comedy"],
    language: "Malayalam",
    certification: "UA",
    categories: ["NOW_SHOWING", "TOP_RATED"],
    isFeatured: false,
    palette: ["#1E293B", "#4F46E5", "#FACC15"],
    symbol: "spark",
    trailerUrl: "https://www.youtube.com/results?search_query=Aavesham+Official+Trailer",
    cast: [{ name: "Fahadh Faasil", role: "Ranga" }]
  },
  {
    externalMovieId: "fallback-coolie",
    slug: "coolie",
    title: "Coolie",
    tagline: "Gold smuggling networks tremble when Deva steps in.",
    overview:
      "A relentless dockyard veteran unravels a sprawling syndicate conspiracy across southern ports in an adrenaline-fueled action thriller.",
    releaseDate: "2026-08-14",
    releaseYear: 2026,
    runtimeMinutes: 155,
    durationLabel: "2h 35m",
    rating: 8.2,
    voteCountLabel: "22K",
    genres: ["Action", "Thriller"],
    language: "Tamil",
    certification: "UA",
    categories: ["UPCOMING", "POPULAR"],
    isFeatured: false,
    palette: ["#78350F", "#CA8A04", "#18181B"],
    symbol: "anchor",
    trailerUrl: "https://www.youtube.com/results?search_query=Coolie+Movie+Teaser",
    cast: [
      { name: "Rajinikanth", role: "Deva" },
      { name: "Nagarjuna", role: "Simon" }
    ]
  },
  {
    externalMovieId: "fallback-mufasa-lion-king",
    slug: "mufasa-the-lion-king",
    title: "Mufasa: The Lion King",
    tagline: "A cub orphaned in wild lands rises as king of the Pride Lands.",
    overview:
      "Rafiki tells young Kiara the sweeping tale of Mufasa and Taka's unlikely brotherhood across rivers, canyons, and snow-capped peaks.",
    releaseDate: "2025-12-20",
    releaseYear: 2025,
    runtimeMinutes: 118,
    durationLabel: "1h 58m",
    rating: 7.8,
    voteCountLabel: "26K",
    genres: ["Animation", "Adventure", "Family"],
    language: "English",
    certification: "U",
    categories: ["NOW_SHOWING", "POPULAR"],
    isFeatured: false,
    palette: ["#7C2D12", "#EA580C", "#FDE047"],
    symbol: "crown",
    trailerUrl: "https://www.youtube.com/results?search_query=Mufasa+The+Lion+King+Trailer",
    cast: [{ name: "Aaron Pierre", role: "Mufasa (Voice)" }]
  },
  {
    externalMovieId: "fallback-navra-maza-navsacha-2",
    slug: "navra-maza-navsacha-2",
    title: "Navra Maza Navsacha 2",
    tagline: "A hilariously chaotic Konkan railway pilgrimage ensues.",
    overview:
      "Vakratunda's family embarks on an eventful coastal journey filled with misunderstandings, diamonds, and classic Marathi situational humour.",
    releaseDate: "2025-09-20",
    releaseYear: 2025,
    runtimeMinutes: 132,
    durationLabel: "2h 12m",
    rating: 7.9,
    voteCountLabel: "17K",
    genres: ["Comedy", "Family"],
    language: "Marathi",
    certification: "U",
    categories: ["NOW_SHOWING"],
    isFeatured: false,
    palette: ["#047857", "#0EA5E9", "#F59E0B"],
    symbol: "compass",
    trailerUrl: "https://www.youtube.com/results?search_query=Navra+Maza+Navsacha+2+Trailer",
    cast: [
      { name: "Sachin Pilgaonkar", role: "Vacky" },
      { name: "Ashok Saraf", role: "Lalchand" }
    ]
  },
  {
    externalMovieId: "fallback-ramayana-part-1",
    slug: "ramayana-part-1",
    title: "Ramayana: Part One",
    tagline: "The timeless epic reimagined for the grand screen.",
    overview:
      "Set across ancient kingdoms and mythic forests, the monumental adaptation explores righteousness, devotion, and courage.",
    releaseDate: "2026-11-06",
    releaseYear: 2026,
    runtimeMinutes: 170,
    durationLabel: "2h 50m",
    rating: 8.9,
    voteCountLabel: "34K",
    genres: ["Mythology", "Adventure", "Drama"],
    language: "Hindi",
    certification: "U",
    categories: ["UPCOMING", "POPULAR", "TOP_RATED"],
    isFeatured: false,
    palette: ["#312E81", "#7C3AED", "#F59E0B"],
    symbol: "bow",
    trailerUrl: "https://www.youtube.com/results?search_query=Ramayana+Movie+Teaser",
    cast: [
      { name: "Ranbir Kapoor", role: "Rama" },
      { name: "Sai Pallavi", role: "Sita" },
      { name: "Yash", role: "Ravana" }
    ]
  }
].map((movie) => ({
  ...movie,
  source: "LOCAL_FALLBACK",
  posterUrl: "",
  backdropUrl: ""
}));

module.exports = {
  DEMO_CINEMAS,
  DEMO_FALLBACK_MOVIES
};
