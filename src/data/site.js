/**
 * Everything the site says about Luke lives here, so the pages only lay it out.
 */

export const EMAIL = 'lukepitstick06@gmail.com';
export const RESUME_URL = '/Luke_Pitstick_Resume.pdf';

export const SOCIALS = [
  { label: 'github', href: 'https://github.com/Luke-Pitstick' },
  { label: 'linkedin', href: 'https://www.linkedin.com/in/luke-pitstick-2ab1a5239/' },
  { label: 'email', href: `mailto:${EMAIL}` },
  { label: 'resume', href: '/resume/' },
];

export const NAV = [
  { label: 'home', href: '/' },
  { label: 'projects', href: '/projects/' },
  { label: 'experience', href: '/experience/' },
  { label: 'blog', href: '/blog/' },
];

/** The @-mentions on the home page: what each hover card shows, and where a click lands. */
export const SOURCES = {
  cu: {
    name: 'CU Boulder',
    logo: '/logos/cu.png',
    role: 'B.S. Computer Science & Political Science',
    dates: 'Student',
    summary: 'Building AI/ML tools for deep technical problems and complex systems.',
    href: 'https://www.colorado.edu/',
  },
  noaa: {
    name: 'NOAA',
    logo: '/logos/noaa.svg',
    role: 'Junior Data Manager',
    dates: 'Oct 2025 – Present',
    summary: 'Python pipelines that validate and report on 10+ TB of oceanographic data a week.',
    href: 'https://www.noaa.gov/',
  },
  wattbyte: {
    name: 'WattByte Nexus',
    logo: '/logos/wattbyte.jpeg',
    role: 'AI/ML Engineer Intern',
    dates: 'Jun 2026 – Aug 2026',
    summary: 'Simulating power line dynamics with ML to help prevent wildfires.',
    href: 'https://www.wattbyte-nexus.com/',
  },
  bsecur: {
    name: 'B-Secur',
    logo: '/logos/bsecur.png',
    role: 'Software Developer Intern',
    dates: 'Jul 2024 – Aug 2024',
    summary: 'Spring Boot internal tools supporting CI/CD operations.',
    href: 'https://www.b-secur.com/',
  },
  rcv: {
    name: 'RCV for Longmont',
    logo: '/logos/rcv.png',
    role: 'Data Science Intern · Web Designer',
    dates: 'Aug 2025 – Dec 2025',
    summary: 'Modeled voting patterns with fixed-effect regression, then redesigned the campaign site.',
    href: 'https://www.rcvforlongmont.org/',
  },
  advancedinteraction: {
    name: 'Advanced Interaction',
    logo: '/logos/advancedinteraction.svg',
    summary: 'Building the human understanding layer for robots.',
    href: 'https://advancedinteraction.io/',
  },
};

export const PROJECTS = [
  {
    title: 'Road Crack Detection Engine',
    kind: 'Computer Vision',
    description: 'YOLO segmentation and LightGlue matching to find, measure, and track road damage across survey video.',
    tags: ['Python', 'YOLO', 'PyTorch', 'OpenCV', 'LightGlue'],
    link: 'https://infradrone.vercel.app/',
    github: 'https://github.com/Luke-Pitstick/road-crack-detection-engine',
    image: '/roaddetection.png',
  },
  {
    title: 'Renewably Wind',
    kind: '1st @ BlasterHacks',
    description: 'Wind farm siting platform that ranks locations with an XGBoost model trained on wind, terrain, and grid data.',
    tags: ['Python', 'XGBoost', 'Polars', 'React', 'FastAPI'],
    link: 'https://renewably-wind.onrender.com',
    github: 'https://github.com/Luke-Pitstick/renewably-wind',
    image: 'https://np69tokggkswfstp.public.blob.vercel-storage.com/website/projects/renewably.png',
  },
  {
    title: 'NYC Rent Price Forecaster',
    kind: 'Forecasting',
    description: 'Hierarchical time series forecasts of NYC rent by borough and neighborhood, in an interactive dashboard.',
    tags: ['Python', 'React', 'Forecasting'],
    link: 'https://nyc-rent-forecast-git-main-lukepitsticks-projects.vercel.app/',
    github: 'https://github.com/Luke-Pitstick/nyc-rent-prices',
    image: '/nycrentpriceforecaster.webp',
  },
  {
    title: 'Taco',
    kind: 'Developer Tools',
    description: 'Python CLI that connects project environments to Jupyter with durable, verified kernels.',
    tags: ['Python', 'Jupyter', 'uv', 'Poetry', 'Conda'],
    link: 'https://github.com/Luke-Pitstick/taco',
    github: 'https://github.com/Luke-Pitstick/taco',
    image: '/taco.png',
  },
  {
    title: 'BrickMe',
    kind: 'HackCU Winner',
    description: 'Browser app that turns photos into LEGO-style 3D models you can inspect and share.',
    tags: ['Python', 'FastAPI', 'Next.js'],
    link: 'https://devpost.com/software/brickme',
    github: 'https://github.com/Luke-Pitstick/brickme',
    image: '/brickme.webp',
  },
  {
    title: 'Atlas Projection Explorer',
    kind: 'Geospatial',
    description: 'Interactive world map for comparing 40 map projections and how they distort size and shape.',
    tags: ['Cartography', 'Geospatial'],
    link: 'https://atlas-projection-explorer.vercel.app/',
    image: '/atlas-projection-explorer.webp',
  },
];

export const EXPERIENCE = [
  {
    role: 'Junior Data Manager',
    company: 'National Oceanic and Atmospheric Administration',
    period: 'Oct 2025 – Present',
    location: 'Boulder, CO',
    highlights: [
      'Managing and cleaning oceanographic datasets for research teams.',
      'Building Python pipelines to automate data validation and reporting.',
      'Processing over 10 TB a week of oceanographic data.',
    ],
  },
  {
    role: 'AI/ML Engineer Intern',
    company: 'WattByte Nexus',
    period: 'Jun 2026 – Aug 2026',
    location: 'Golden, CO',
    highlights: [
      'Designed digital and simulation systems for modeling power line dynamics to help prevent wildfires.',
      'Used AI/ML to model complex physical dynamics, speed up simulations, and reduce costs.',
      'Built with AWS and Redis for continuous-loop simulations.',
    ],
  },
  {
    role: 'Data Science Intern',
    company: 'Ranked Choice Voting for Longmont',
    period: 'Aug 2025 – Dec 2025',
    location: 'Boulder, CO',
    highlights: [
      'Made charts and visualizations to support targeted campaign efforts.',
      'Modeled voting patterns and preferences with fixed-effect linear regression to inform strategy.',
    ],
  },
  {
    role: 'Freelance Web Designer',
    company: 'Independent',
    period: 'Freelance',
    location: 'Remote',
    highlights: [
      "Rebuilt Just Vote Colorado's voting-location map.",
      'Completely redesigned the Ranked Choice Voting for Longmont website.',
    ],
    link: { label: 'design portfolio', href: '/portfolio/' },
  },
  {
    role: 'Student Software Developer',
    company: 'University of Colorado Boulder',
    period: 'Aug 2024 – Jun 2025',
    location: 'Boulder, CO',
    highlights: [
      'Made tools to support the automatic handling of student data.',
      'Used Selenium and C# to automate website operations.',
    ],
  },
  {
    role: 'Software Developer Intern',
    company: 'B-Secur',
    period: 'Jul 2024 – Aug 2024',
    location: 'Remote',
    highlights: ['Used Spring Boot to build internal tools that support CI/CD operations.'],
  },
];
