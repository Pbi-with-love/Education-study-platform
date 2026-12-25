import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';

export default function Board() {
  return (
    <Page>
      <CommunityNav />
      <PageHeader
        title="Question board"
        description="Questions that found no answer in their room."
      />
    </Page>
  );
}
