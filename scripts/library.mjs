// Builds public/library/exercises.json from open data. Run: npm run library
//
// - Exercises and photos: free-exercise-db (The Unlicense), pinned to a commit.
//   Photos are served from jsDelivr at that commit. Note: the dataset's README asks users to
//   check the photos' copyright before commercial use; review before a public launch.
// - Videos: wger.de (CC BY-SA, credited per video), matched to exercises by hand below.
import { mkdirSync, writeFileSync } from 'node:fs'

const FEDB_SHA = '1970b4a8326c2e2f65d289aca7f9b7420fddf48e'
const IMG_BASE = `https://cdn.jsdelivr.net/gh/yuhonas/free-exercise-db@${FEDB_SHA}/exercises/`

// wger exercise (English name) → free-exercise-db exercise name. Checked by hand.
const VIDEO_MATCH = {
  'Tricep Dumbbell Kickback': 'Tricep Dumbbell Kickback',
  'Sumo Deadlift': 'Sumo Deadlift',
  'Straight-Arm Pulldown (Cable)': 'Straight-Arm Pulldown',
  'Standing Calf Raises': 'Standing Calf Raises',
  'Smith machine squat': 'Smith Machine Squat',
  'Shoulder Press, on Machine': 'Machine Shoulder (Military) Press',
  'Shoulder Press, Barbell': 'Barbell Shoulder Press',
  'Romanian Deadlift': 'Romanian Deadlift',
  'Leg Press': 'Leg Press',
  'Hammer Curls': 'Hammer Curls',
  'Cable Chest Press - Incline': 'Incline Cable Chest Press',
  'Shoulder Press, Dumbbells': 'Dumbbell Shoulder Press',
  'Barbell Lunges Walking': 'Barbell Walking Lunge',
  'Seated Cable Row': 'Seated Cable Rows',
  'One Arm Triceps Extensions on Cable': 'Cable One Arm Tricep Extension',
  'Preacher Curls': 'Preacher Curl',
  'Front Squats': 'Front Squat (Clean Grip)',
  'Hack Squats': 'Hack Squat',
  'Biceps Curls With Dumbbell': 'Dumbbell Bicep Curl',
  Facepull: 'Face Pull',
  'Shrugs, Dumbbells': 'Dumbbell Shrug',
  'Pull-ups': 'Pullups',
  'Incline Bench Press - Barbell': 'Barbell Incline Bench Press - Medium Grip',
  'Overhead Cable Tricep Extension': 'Cable Rope Overhead Triceps Extension',
  'Bent Over Dumbbell Rows (Two Arms)': 'Bent Over Two-Dumbbell Row',
  'Bent Over Dumbbell Rows (Single Arm)': 'One-Arm Dumbbell Row',
  'Alternating Biceps Curls With Dumbbell': 'Dumbbell Alternate Bicep Curl',
  'Fly With Dumbbells': 'Dumbbell Flyes',
  'Lateral Raises': 'Side Lateral Raise',
  'Incline Bench Press - Dumbbell': 'Incline Dumbbell Press',
  'Sitting Calf Raises': 'Seated Calf Raise',
  'Skullcrusher SZ-bar': 'EZ-Bar Skullcrusher',
  'Leverage Machine Chest Press': 'Leverage Chest Press',
  'Tricep Rope Pushdowns': 'Triceps Pushdown - Rope Attachment',
  'Leverage Machine Iso Row': 'Leverage Iso Row',
  'Biceps Curl With Cable': 'Standing Biceps Cable Curl',
  'Leg Curls (laying)': 'Lying Leg Curls',
  'Leg Curls (sitting)': 'Seated Leg Curl',
  'Biceps Curls With Barbell': 'Barbell Curl',
  'Flat Machine Press': 'Machine Bench Press',
  Squats: 'Barbell Squat',
  'Bench Press': 'Barbell Bench Press - Medium Grip',
  Deadlifts: 'Barbell Deadlift',
  Dips: 'Dips - Chest Version',
  'Hip Thrust': 'Barbell Hip Thrust',
  'Bent Over Rowing': 'Bent Over Barbell Row',
  'Benchpress Dumbbells': 'Dumbbell Bench Press',
  'Bulgarian Squat with Dumbbells': 'Split Squat with Dumbbells',
  'Machine Hip Abduction': 'Thigh Abductor',
  'Seated Hip Adduction': 'Thigh Adductor',
  'Lat Pull Down (Straight Back)': 'Wide-Grip Lat Pulldown',
  'Front Raises': 'Front Dumbbell Raise',
  'Front Raise (Cable)': 'Front Cable Raise',
  'Pec deck rear delt fly': 'Reverse Machine Flyes',
  'Upright Row, SZ-bar': 'Upright Barbell Row',
  'Dumbbell Lunges Walking': 'Dumbbell Lunges',
  'Overhead Press': 'Standing Military Press',
}

const get = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'kinetra-library-build' } })
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  return r.json()
}

const fedb = await get(`https://raw.githubusercontent.com/yuhonas/free-exercise-db/${FEDB_SHA}/dist/exercises.json`)
const [videos, info, licenses] = await Promise.all([
  get('https://wger.de/api/v2/video/?limit=500'),
  get('https://wger.de/api/v2/exerciseinfo/?limit=2000'),
  get('https://wger.de/api/v2/license/'),
])
const licName = Object.fromEntries(licenses.results.map((l) => [l.id, { name: l.short_name, url: l.url }]))
const infoById = Object.fromEntries(info.results.map((e) => [e.id, e]))
const byName = Object.fromEntries(fedb.map((e) => [e.name, e]))

for (const target of Object.values(VIDEO_MATCH)) if (!byName[target]) throw new Error(`No exercise named "${target}"`)

// One video per exercise: the wger main video if there is one.
const videoFor = {}
const sorted = [...videos.results].sort((a, b) => Number(b.is_main) - Number(a.is_main))
for (const v of sorted) {
  const e = infoById[v.exercise]
  const en = e?.translations.find((t) => t.language === 2)?.name
  const target = en && VIDEO_MATCH[en]
  if (!target) continue
  const id = byName[target].id
  if (videoFor[id]) continue
  const lic = licName[v.license] ?? { name: 'CC BY-SA', url: '' }
  videoFor[id] = { url: v.video, by: v.license_author || 'wger contributors', license: lic.name, license_url: lic.url, source: `https://wger.de/exercise/${v.exercise}/view/` }
}

const items = fedb.map((e) => ({
  id: e.id,
  name: e.name,
  category: e.category,
  equipment: e.equipment ?? 'none',
  level: e.level,
  force: e.force ?? null,
  mechanic: e.mechanic ?? null,
  primary: e.primaryMuscles,
  secondary: e.secondaryMuscles,
  steps: e.instructions,
  images: e.images.length,
  ...(videoFor[e.id] ? { video: videoFor[e.id] } : {}),
}))

mkdirSync('public/library', { recursive: true })
writeFileSync(
  'public/library/exercises.json',
  JSON.stringify({
    version: 1,
    image_base: IMG_BASE,
    sources: {
      exercises: { name: 'free-exercise-db', url: 'https://github.com/yuhonas/free-exercise-db', license: 'The Unlicense' },
      videos: { name: 'wger', url: 'https://wger.de', license: 'CC BY-SA (credited per video)' },
    },
    items,
  }),
)
console.log(`${items.length} exercises, ${Object.keys(videoFor).length} with video`)
