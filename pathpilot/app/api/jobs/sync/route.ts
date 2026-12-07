import { NextResponse } from 'next/server'
import { getConsolidatedJobs } from '@/lib/jobs-live'

export async function GET() {
  try {
    const { jobs, liveCount, lastSyncedAt } = await getConsolidatedJobs(true)
    return NextResponse.json({
      success: true,
      message: 'Jobs catalog synchronized successfully',
      total_active_jobs: jobs.length,
      live_jobs_synced: liveCount,
      synced_at: lastSyncedAt,
    })
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Sync failed' },
      { status: 500 }
    )
  }
}

export async function POST() {
  return GET()
}
