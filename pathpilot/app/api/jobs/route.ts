import { NextRequest, NextResponse } from 'next/server'
import { getConsolidatedJobs } from '@/lib/jobs-live'

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url)
  const search = searchParams.get('search')?.toLowerCase().trim()
  const country = searchParams.get('country')
  const workMode = searchParams.get('work_mode')
  const roleCategory = searchParams.get('role_category')
  const expRange = searchParams.get('exp_range')
  const refresh = searchParams.get('refresh') === 'true'
  const limit = parseInt(searchParams.get('limit') || '350', 10)
  const offset = parseInt(searchParams.get('offset') || '0', 10)

  const { jobs: allJobs, liveCount, lastSyncedAt } = await getConsolidatedJobs(refresh)

  let filtered = allJobs.filter((j) => j.status !== 'closed')

  if (country && country !== 'All') {
    if (country === 'India') {
      filtered = filtered.filter((j) => j.country.toLowerCase() === 'india')
    } else if (country === 'Global') {
      filtered = filtered.filter((j) => j.country.toLowerCase() !== 'india' || j.work_mode.toLowerCase() === 'remote')
    }
  }

  if (workMode && workMode !== 'All') {
    filtered = filtered.filter((j) => j.work_mode.toLowerCase() === workMode.toLowerCase())
  }

  if (roleCategory && roleCategory !== 'All') {
    filtered = filtered.filter((j) => j.role_category.toLowerCase().includes(roleCategory.toLowerCase()))
  }

  if (expRange && expRange !== 'All') {
    if (expRange === '0-1' || expRange === 'fresher') {
      filtered = filtered.filter((j) => {
        const t = j.title.toLowerCase()
        if (t.includes('intern') || t.includes('internship') || t.includes('fellow')) return true
        return j.exp_min <= 1 && j.exp_max <= 2
      })
    } else if (expRange === '1-3' || expRange === 'early') {
      filtered = filtered.filter((j) => (j.exp_min >= 1 && j.exp_min <= 3) || (j.exp_min === 0 && j.exp_max >= 3))
    } else if (expRange === '3+' || expRange === 'senior') {
      filtered = filtered.filter((j) => j.exp_max >= 3 || j.exp_min >= 3)
    }
  }

  if (search) {
    filtered = filtered.filter(
      (j) =>
        j.title.toLowerCase().includes(search) ||
        j.company.toLowerCase().includes(search) ||
        (j.skills && j.skills.some((sk) => sk.toLowerCase().includes(search))) ||
        (j.location && j.location.toLowerCase().includes(search))
    )
  }

  const paginated = filtered.slice(offset, offset + limit)

  return NextResponse.json({
    total: filtered.length,
    live_count: liveCount,
    limit,
    offset,
    has_more: offset + limit < filtered.length,
    jobs: paginated,
    last_verified: lastSyncedAt,
  })
}
