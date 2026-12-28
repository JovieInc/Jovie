export const ProfilePrimaryTabPanel = ({
  mode,
  dsps,
  catalogLoadFailed,
  visitorAssignmentResolved,
  creditSegments,
  contacts,
  modeCardAccents,
}: {
  readonly mode: string;
  readonly dsps?: readonly { readonly key: string }[];
  readonly catalogLoadFailed?: boolean;
  readonly visitorAssignmentResolved?: boolean;
  readonly creditSegments?: readonly { readonly type: string }[];
  readonly contacts?: readonly { readonly id: string }[];
  readonly modeCardAccents?: Record<string, { accent: string }>;
}) => (
  <div
    data-testid={`mock-primary-tab-panel-${mode}`}
    data-dsps={(dsps ?? []).map(dsp => dsp.key).join('|')}
    data-catalog-load-failed={catalogLoadFailed ? 'true' : 'false'}
    data-visitor-assignment-resolved={
      visitorAssignmentResolved === false ? 'false' : 'true'
    }
    data-credit-segments={(creditSegments ?? [])
      .map(segment => segment.type)
      .join('|')}
    data-contacts={(contacts ?? []).map(contact => contact.id).join('|')}
    data-accents={
      modeCardAccents
        ? ['listen', 'events', 'payments', 'stay-close']
            .map(kind => modeCardAccents[kind]?.accent)
            .join(',')
        : undefined
    }
  />
);
