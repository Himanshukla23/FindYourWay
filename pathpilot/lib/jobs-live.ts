import { FALLBACK_PM_JOBS } from '@/lib/jobs-fallback'
import { JobListing, WorkMode, JobCategory } from '@/types'

let cachedJobs: JobListing[] = []
let cachedLiveCount = 0
let lastFetchedTime = 0
const CACHE_TTL_MS = 30 * 60 * 1000 // 30 minutes

/**
 * Decodes common HTML entities and converts HTML markup into clean readable text.
 */
export function htmlToReadableText(rawHtml: string | undefined | null): string {
  if (!rawHtml) return ''
  let text = String(rawHtml)

  // Preserve list items and paragraph breaks cleanly
  text = text.replace(/<\s*br\s*\/?\s*>/gi, '\n')
  text = text.replace(/<\/\s*(p|div|h[1-6]|tr|section|article)\s*>/gi, '\n\n')
  text = text.replace(/<\s*li[^>]*>/gi, '\n• ')
  text = text.replace(/<\/\s*li\s*>/gi, '')
  text = text.replace(/<[^>]+>/g, ' ')

  // Decode named entities
  const entities: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&ndash;': '–',
    '&mdash;': '—',
    '&bull;': '•',
    '&rsquo;': '’',
    '&lsquo;': '‘',
    '&rdquo;': '”',
    '&ldquo;': '“',
    '&hellip;': '...',
  }
  text = text.replace(/&[a-zA-Z0-9#]+;/g, (match) => {
    if (entities[match]) return entities[match]
    if (match.startsWith('&#x') || match.startsWith('&#X')) {
      const code = parseInt(match.slice(3, -1), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ' '
    }
    if (match.startsWith('&#')) {
      const code = parseInt(match.slice(2, -1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : ' '
    }
    return ' '
  })

  // Normalize horizontal whitespace while keeping paragraph breaks
  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return text
}

function buildSummaryAndFull(rawDescription: string | undefined | null, fallbackLine: string): { summary: string; full: string } {
  const clean = htmlToReadableText(rawDescription)
  if (!clean || clean.length < 30) {
    return {
      summary: fallbackLine,
      full: fallbackLine,
    }
  }
  const singleLine = clean.replace(/\s+/g, ' ').trim()
  const summary = singleLine.length > 210 ? `${singleLine.slice(0, 207).trim()}...` : singleLine
  const full = clean.length > 4500 ? `${clean.slice(0, 4497).trim()}...` : clean
  return { summary, full }
}

function inferCategory(title: string, extraText: string = ''): JobCategory {
  const t = `${title} ${extraText}`.toLowerCase()
  if (
    /\bproduct manager\b/.test(t) ||
    /\bproduct owner\b/.test(t) ||
    /\bproduct intern\b/.test(t) ||
    /\bproduct management\b/.test(t) ||
    /\bapm\b/.test(t) ||
    /\bproduct ops\b/.test(t) ||
    /\bproduct operations\b/.test(t) ||
    /\bproduct lead\b/.test(t)
  ) {
    return 'Product'
  }
  if (/\bai\b/.test(t) || /\bartificial intelligence\b/.test(t) || /\bmachine learning\b/.test(t) || /\bml\b/.test(t) || /\bllm\b/.test(t) || /\bgenai\b/.test(t)) {
    return 'AI & Machine Learning'
  }
  if (/\bdata scientist\b/.test(t) || /\bdata analyst\b/.test(t) || /\bdata engineer\b/.test(t) || /\banalytics\b/.test(t) || /\bbusiness analyst\b/.test(t)) {
    return 'Data & Analytics'
  }
  if (/\bproduct design\b/.test(t) || /\bui\/ux\b/.test(t) || /\bux\b/.test(t) || /\bui\b/.test(t) || /\bdesigner\b/.test(t)) {
    return 'Design'
  }
  if (/\bdevops\b/.test(t) || /\bcloud\b/.test(t) || /\bsre\b/.test(t) || /\binfrastructure\b/.test(t) || /\bkubernetes\b/.test(t) || /\bplatform engineer\b/.test(t)) {
    return 'Cloud & DevOps'
  }
  if (/\bsoftware\b/.test(t) || /\bdeveloper\b/.test(t) || /\bfullstack\b/.test(t) || /\bfull-stack\b/.test(t) || /\bbackend\b/.test(t) || /\bfrontend\b/.test(t) || /\bengineer\b/.test(t)) {
    return 'Software Engineering'
  }
  return 'Product'
}

function isRelevantTechOrProduct(title: string, extraText: string = ''): boolean {
  const titleLower = title.toLowerCase()
  const excludedTitlePatterns = [
    /\bclaims\b/, /\bnurse\b/, /\bmedical\b/, /\bpharmacy\b/, /\bclinical\b/,
    /\bpower system\b/, /\bmechanical\b/, /\bcivil\b/, /\bhvac\b/, /\baccounting\b/,
    /\bpayroll\b/, /\btax\b/, /\bcustomer service\b/, /\bcall center\b/, /\bdriver\b/,
  ]
  if (excludedTitlePatterns.some((re) => re.test(titleLower))) {
    return false
  }

  const patterns = [
    /\bproduct\b/, /\bapm\b/, /\bsoftware\b/, /\bdeveloper\b/, /\bfrontend\b/, /\bfront-end\b/,
    /\bbackend\b/, /\bback-end\b/, /\bfull stack\b/, /\bfullstack\b/, /\bfull-stack\b/,
    /\bweb engineer\b/, /\bmobile engineer\b/, /\bios\b/, /\bandroid\b/, /\breact\b/,
    /\bai\b/, /\bmachine learning\b/, /\bml\b/, /\bllm\b/, /\bdata scientist\b/,
    /\bdata analyst\b/, /\bdata engineer\b/, /\banalytics\b/, /\bproduct design\b/,
    /\bui\/ux\b/, /\bux\b/, /\bdevops\b/, /\bsre\b/, /\bcloud\b/, /\bqa\b/,
    /\bplatform engineer\b/, /\bsystems engineer\b/, /\bsecurity engineer\b/,
  ]
  const combined = `${titleLower} ${extraText.toLowerCase()}`
  return patterns.some((re) => re.test(titleLower)) || (/\bproduct\b|\bsoftware\b|\bai\b/.test(combined) && /\bintern\b|\bengineer\b|\bmanager\b|\bdesigner\b|\banalyst\b/.test(titleLower))
}

function inferExperience(title: string, levelHint: string = ''): { exp_min: number; exp_max: number } {
  const t = `${title} ${levelHint}`.toLowerCase()
  if (/\bintern\b/.test(t) || /\binternship\b/.test(t) || /\bfellow\b/.test(t)) {
    return { exp_min: 0, exp_max: 1 }
  }
  if (/\bassociate\b/.test(t) || /\bjunior\b/.test(t) || /\bjr\.?\b/.test(t) || /\bapm\b/.test(t) || /\bentry\b/.test(t) || /\bgraduate\b/.test(t) || /\bnew grad\b/.test(t)) {
    return { exp_min: 0, exp_max: 2 }
  }
  if (/\bsenior\b/.test(t) || /\bsr\.?\b/.test(t) || /\blead\b/.test(t) || /\bprincipal\b/.test(t) || /\bstaff\b/.test(t) || /\bdirector\b/.test(t) || /\bvp\b/.test(t) || /\bhead of\b/.test(t)) {
    return { exp_min: 3, exp_max: 7 }
  }
  return { exp_min: 1, exp_max: 3 }
}

function inferCountry(locationText: string): string {
  const loc = locationText.toLowerCase()
  if (
    loc.includes('india') ||
    loc.includes('bengaluru') ||
    loc.includes('bangalore') ||
    loc.includes('delhi') ||
    loc.includes('gurgaon') ||
    loc.includes('gurugram') ||
    loc.includes('noida') ||
    loc.includes('mumbai') ||
    loc.includes('pune') ||
    loc.includes('hyderabad') ||
    loc.includes('chennai') ||
    loc.includes('kolkata')
  ) {
    return 'India'
  }
  return 'Global'
}

function normalizeRemotiveJob(item: any): JobListing | null {
  try {
    const title = String(item.title || '').trim()
    const company = String(item.company_name || '').trim()
    if (!title || !company || !item.url) return null

    const location = String(item.candidate_required_location || 'Remote (Global)').trim()
    const country = inferCountry(location)
    const { exp_min, exp_max } = inferExperience(title)
    const role_category = inferCategory(title, item.category || '')
    const { summary, full } = buildSummaryAndFull(
      item.description,
      `Live remote ${title} role at ${company} (${location}).`
    )
    const rawSkills = Array.isArray(item.tags) && item.tags.length > 0 ? item.tags : [role_category, 'Remote']

    return {
      id: `remotive-${item.id}`,
      hash_id: `remotive-${item.id}`,
      title,
      company,
      company_logo: item.company_logo || undefined,
      location,
      country,
      work_mode: 'Remote' as WorkMode,
      exp_min,
      exp_max,
      salary_display: item.salary ? String(item.salary).trim() : 'Disclosed on Official Posting',
      skills: rawSkills.slice(0, 6).map((s: any) => String(s).trim()).filter(Boolean),
      role_category,
      tier: 2,
      apply_url: item.url,
      source: 'Remotive Live',
      status: 'new',
      jd_summary: summary,
      jd_full: full,
      verified_at: new Date().toISOString(),
      posted_at: item.publication_date ? new Date(item.publication_date).toISOString() : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

function normalizeHimalayasJob(item: any): JobListing | null {
  try {
    const title = String(item.title || '').trim()
    const company = String(item.companyName || '').trim()
    const applyUrl = item.applicationLink || item.guid
    if (!title || !company || !applyUrl) return null
    if (!isRelevantTechOrProduct(title, (item.categories || []).join(' '))) return null

    const locArray = Array.isArray(item.locationRestrictions) && item.locationRestrictions.length > 0
      ? item.locationRestrictions
      : ['Remote (Worldwide)']
    const location = locArray.join(', ')
    const country = inferCountry(location)
    const seniorityHint = Array.isArray(item.seniority) ? item.seniority.join(' ') : String(item.seniority || '')
    const { exp_min, exp_max } = inferExperience(title, seniorityHint)
    const role_category = inferCategory(title, (item.categories || []).join(' '))

    let salaryDisplay = 'Disclosed on Official Posting'
    if (item.minSalary && item.maxSalary) {
      const curr = item.currency || 'USD'
      salaryDisplay = `${curr} ${Number(item.minSalary).toLocaleString()}–${Number(item.maxSalary).toLocaleString()}`
    }

    const { summary, full } = buildSummaryAndFull(
      item.description || item.excerpt,
      `${company} is hiring for ${title} (${location}).`
    )
    const skills = Array.isArray(item.categories) && item.categories.length > 0
      ? item.categories.slice(0, 6)
      : [role_category, 'Remote']

    const pubIso = item.pubDate
      ? new Date(typeof item.pubDate === 'number' ? item.pubDate * 1000 : item.pubDate).toISOString()
      : new Date().toISOString()

    return {
      id: `himalayas-${item.guid || item.companySlug + '-' + title.slice(0, 20)}`,
      hash_id: `himalayas-${item.guid || title}`,
      title,
      company,
      company_logo: item.companyLogo || undefined,
      location,
      country,
      work_mode: 'Remote' as WorkMode,
      exp_min,
      exp_max,
      salary_display: salaryDisplay,
      skills,
      role_category,
      tier: 2,
      apply_url: applyUrl,
      source: 'Himalayas Live',
      status: 'new',
      jd_summary: summary,
      jd_full: full,
      verified_at: new Date().toISOString(),
      posted_at: pubIso,
    }
  } catch {
    return null
  }
}

function normalizeJobicyJob(item: any): JobListing | null {
  try {
    const title = htmlToReadableText(item.jobTitle)
    const company = htmlToReadableText(item.companyName)
    if (!title || !company || !item.url) return null
    const industries = Array.isArray(item.jobIndustry) ? item.jobIndustry.join(' ') : String(item.jobIndustry || '')
    if (!isRelevantTechOrProduct(title, industries)) return null

    const location = htmlToReadableText(item.jobGeo) || 'Remote (Global)'
    const country = inferCountry(location)
    const { exp_min, exp_max } = inferExperience(title, String(item.jobLevel || ''))
    const role_category = inferCategory(title, industries)
    const { summary, full } = buildSummaryAndFull(
      item.jobDescription || item.jobExcerpt,
      `${company} is hiring a remote ${title} (${location}).`
    )
    const skills = Array.isArray(item.jobIndustry) && item.jobIndustry.length > 0
      ? item.jobIndustry.map((s: any) => htmlToReadableText(s)).slice(0, 5)
      : [role_category]

    return {
      id: `jobicy-${item.id}`,
      hash_id: `jobicy-${item.id}`,
      title,
      company,
      company_logo: item.companyLogo || undefined,
      location,
      country,
      work_mode: 'Remote' as WorkMode,
      exp_min,
      exp_max,
      salary_display: 'Disclosed on Official Posting',
      skills,
      role_category,
      tier: 2,
      apply_url: item.url,
      source: 'Jobicy Live',
      status: 'new',
      jd_summary: summary,
      jd_full: full,
      verified_at: new Date().toISOString(),
      posted_at: item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

function normalizeAshbyJob(item: any, companyName: string): JobListing | null {
  try {
    if (item.isListed === false) return null
    const title = String(item.title || '').trim()
    const applyUrl = item.applyUrl || item.jobUrl
    if (!title || !applyUrl) return null
    const dept = `${item.department || ''} ${item.team || ''}`
    if (!isRelevantTechOrProduct(title, dept)) return null

    const location = String(item.location || 'Remote / Hybrid').trim()
    const country = inferCountry(location)
    const workMode: WorkMode = item.isRemote || item.workplaceType === 'Remote'
      ? 'Remote'
      : item.workplaceType === 'Hybrid'
        ? 'Hybrid'
        : 'On-site'
    const { exp_min, exp_max } = inferExperience(title)
    const role_category = inferCategory(title, dept)
    const { summary, full } = buildSummaryAndFull(
      item.descriptionPlain || item.descriptionHtml,
      `${companyName} is hiring for ${title} in ${location}.`
    )

    return {
      id: `ashby-${companyName.toLowerCase()}-${item.id}`,
      hash_id: `ashby-${item.id}`,
      title,
      company: companyName,
      location,
      country,
      work_mode: workMode,
      exp_min,
      exp_max,
      salary_display: 'Disclosed on Official Portal',
      skills: [role_category, item.team || item.department || 'Product & Tech'].filter(Boolean).slice(0, 5),
      role_category,
      tier: 1,
      apply_url: applyUrl,
      source: 'Ashby ATS',
      status: 'new',
      jd_summary: summary,
      jd_full: full,
      verified_at: new Date().toISOString(),
      posted_at: item.publishedAt ? new Date(item.publishedAt).toISOString() : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

function normalizeGreenhouseJob(item: any, companyName: string): JobListing | null {
  try {
    const title = String(item.title || '').trim()
    const applyUrl = item.absolute_url
    if (!title || !applyUrl) return null
    const dept = Array.isArray(item.departments) ? item.departments.map((d: any) => d.name).join(' ') : ''
    if (!isRelevantTechOrProduct(title, dept)) return null

    const location = String(item.location?.name || 'Remote / Global').trim()
    const country = inferCountry(location)
    const workMode: WorkMode = location.toLowerCase().includes('remote') ? 'Remote' : 'Hybrid'
    const { exp_min, exp_max } = inferExperience(title)
    const role_category = inferCategory(title, dept)
    const { summary, full } = buildSummaryAndFull(
      item.content,
      `${companyName} is hiring for ${title} (${location}).`
    )

    return {
      id: `gh-${companyName.toLowerCase()}-${item.id}`,
      hash_id: `gh-${item.id}`,
      title,
      company: companyName,
      location,
      country,
      work_mode: workMode,
      exp_min,
      exp_max,
      salary_display: 'Disclosed on Official Portal',
      skills: [role_category, ...dept.split(/\s+/).filter((w: string) => w.length > 2)].slice(0, 5),
      role_category,
      tier: 1,
      apply_url: applyUrl,
      source: 'Greenhouse ATS',
      status: 'active',
      jd_summary: summary,
      jd_full: full,
      verified_at: new Date().toISOString(),
      posted_at: item.updated_at ? new Date(item.updated_at).toISOString() : new Date().toISOString(),
    }
  } catch {
    return null
  }
}

async function fetchWithTimeout(url: string, timeoutMs: number = 6000): Promise<any | null> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'PathPilot-Career-Platform/2.0' },
      cache: 'no-store',
    })
    clearTimeout(timer)
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

/**
 * Fetches fresh live jobs from multiple official open job feeds & public ATS APIs in parallel.
 */
export async function fetchLiveFeedJobs(): Promise<JobListing[]> {
  const liveJobs: JobListing[] = []

  const [remotiveProd, remotiveAI, remotiveSwe, himalayasData, jobicyData, ashbyNotion, ashbyLinear, ghFigma] =
    await Promise.all([
      fetchWithTimeout('https://remotive.com/api/remote-jobs?category=product&limit=25', 6000),
      fetchWithTimeout('https://remotive.com/api/remote-jobs?category=artificial-intelligence&limit=15', 6000),
      fetchWithTimeout('https://remotive.com/api/remote-jobs?category=software-development&limit=20', 6000),
      fetchWithTimeout('https://himalayas.app/jobs/api?limit=35', 6000),
      fetchWithTimeout('https://jobicy.com/api/v2/remote-jobs?count=35', 6000),
      fetchWithTimeout('https://api.ashbyhq.com/posting-api/job-board/notion', 6000),
      fetchWithTimeout('https://api.ashbyhq.com/posting-api/job-board/linear', 6000),
      fetchWithTimeout('https://boards-api.greenhouse.io/v1/boards/figma/jobs?content=true', 6500),
    ])

  for (const feed of [remotiveProd, remotiveAI, remotiveSwe]) {
    if (Array.isArray(feed?.jobs)) {
      for (const raw of feed.jobs) {
        const job = normalizeRemotiveJob(raw)
        if (job) liveJobs.push(job)
      }
    }
  }

  if (Array.isArray(himalayasData?.jobs)) {
    for (const raw of himalayasData.jobs) {
      const job = normalizeHimalayasJob(raw)
      if (job) liveJobs.push(job)
    }
  }

  if (Array.isArray(jobicyData?.jobs)) {
    for (const raw of jobicyData.jobs) {
      const job = normalizeJobicyJob(raw)
      if (job) liveJobs.push(job)
    }
  }

  if (Array.isArray(ashbyNotion?.jobs)) {
    for (const raw of ashbyNotion.jobs.slice(0, 25)) {
      const job = normalizeAshbyJob(raw, 'Notion')
      if (job) liveJobs.push(job)
    }
  }

  if (Array.isArray(ashbyLinear?.jobs)) {
    for (const raw of ashbyLinear.jobs.slice(0, 20)) {
      const job = normalizeAshbyJob(raw, 'Linear')
      if (job) liveJobs.push(job)
    }
  }

  if (Array.isArray(ghFigma?.jobs)) {
    for (const raw of ghFigma.jobs.slice(0, 25)) {
      const job = normalizeGreenhouseJob(raw, 'Figma')
      if (job) liveJobs.push(job)
    }
  }

  // Sort live jobs newest first
  liveJobs.sort((a, b) => new Date(b.posted_at).getTime() - new Date(a.posted_at).getTime())
  return liveJobs
}

/**
 * Returns consolidated live + verified seed jobs, deduplicating and caching only when live feeds succeed.
 */
export async function getConsolidatedJobs(forceRefresh: boolean = false): Promise<{
  jobs: JobListing[]
  liveCount: number
  lastSyncedAt: string
}> {
  const now = Date.now()
  const isCacheValid = cachedJobs.length > 0 && cachedLiveCount > 0 && now - lastFetchedTime < CACHE_TTL_MS

  if (isCacheValid && !forceRefresh) {
    return {
      jobs: cachedJobs,
      liveCount: cachedLiveCount,
      lastSyncedAt: new Date(lastFetchedTime).toISOString(),
    }
  }

  const liveJobs = await fetchLiveFeedJobs()
  const seenMap = new Set<string>()
  const mergedList: JobListing[] = []
  let uniqueLiveCount = 0

  for (const job of liveJobs) {
    const key = `${job.company.toLowerCase().trim()}|${job.title.toLowerCase().trim()}`
    if (!seenMap.has(key)) {
      seenMap.add(key)
      mergedList.push(job)
      uniqueLiveCount++
    }
  }

  for (const job of FALLBACK_PM_JOBS) {
    const key = `${job.company.toLowerCase().trim()}|${job.title.toLowerCase().trim()}`
    if (!seenMap.has(key)) {
      seenMap.add(key)
      mergedList.push(job)
    }
  }

  // Only cache if we actually got live jobs (never poison cache on transient outage)
  if (uniqueLiveCount > 0) {
    cachedJobs = mergedList
    cachedLiveCount = uniqueLiveCount
    lastFetchedTime = now
  }

  return {
    jobs: mergedList,
    liveCount: uniqueLiveCount,
    lastSyncedAt: new Date(now).toISOString(),
  }
}
