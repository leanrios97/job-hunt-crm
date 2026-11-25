import { createQueryKeys, dependsOn, type ListParams } from '../../shared/api'

/** CV variant reads (the `cvVariants` resource in hooks.ts is built on this root), including each rendered CV. */
export const cvKeys = createQueryKeys<ListParams>('cv-variants')

// Applications sent with each CV variant.
dependsOn('applications:any', [cvKeys.all])

// An applied interview proposal changes the profile, so every CV variant and its rendered CV too.
dependsOn('interview:applied', [cvKeys.all])

// Rendered CVs follow the order of the profile's sections.
dependsOn('profile:reordered', [cvKeys.all])
