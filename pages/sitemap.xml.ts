import type { GetServerSideProps } from 'next'

import Class from '@/models/Class'
import { buildSitemap, currentClassesFilter, sitemapPaths } from '@/utils/classIndexing'
import mongoConnection from '@/utils/mongoConnection'
import { easternNow } from '@/utils/termAutomation'

const Sitemap = () => null

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  await mongoConnection()
  const { today } = easternNow(new Date())
  const classes = await Class.find(currentClassesFilter(today)).select('subjectNumber term academicYear').lean()

  res.setHeader('Content-Type', 'application/xml')
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.end(buildSitemap(sitemapPaths(classes)))
  return { props: {} }
}

export default Sitemap
