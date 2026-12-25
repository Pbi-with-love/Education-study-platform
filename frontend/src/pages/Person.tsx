import { Page } from '../components/layout/Page';
import { PersonView } from '../features/social';

export default function Person({ userId }: { userId: string }) {
  return (
    <Page>
      <PersonView userId={userId} />
    </Page>
  );
}
