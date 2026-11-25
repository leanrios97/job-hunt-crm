import { ALL, type Id } from '../../../../shared/api'
import { content } from '../../hooks'

/** The project's topics as select options (a topic is always optional on pieces and ideas). */
export function useTopicOptions(projectId: Id) {
  const { data } = content.topics.useList({ ...ALL, project: projectId })
  return (data?.results ?? []).map((topic) => ({ value: String(topic.id), label: topic.name }))
}
