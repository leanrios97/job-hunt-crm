declare module '../../shared/api/invalidation' {
  interface InvalidationSources {
    /** A turn that reached the backend ended (done, error or abort): it saved the conversation and its billed calls. */
    'assistant:turn': true
  }
}

export {}
