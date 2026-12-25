import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';

export default function MyQuestions() {
  return (
    <Page>
      <CommunityNav />
      <PageHeader title="My questions" description="Only you see this page." />
    </Page>
  );
}
