import { CommunityNav } from '../components/layout/CommunityNav';
import { Page, PageHeader } from '../components/layout/Page';
import { MyQuestions as MyQuestionsView } from '../features/board';

export default function MyQuestions({ myDisplayName }: { myDisplayName: string }) {
  return (
    <Page>
      <CommunityNav />
      <PageHeader title="My questions" description="Only you see this page." />
      <MyQuestionsView myDisplayName={myDisplayName} />
    </Page>
  );
}
