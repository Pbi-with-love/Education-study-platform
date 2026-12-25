import { useQuery } from '@tanstack/react-query';
import { Page } from '../components/layout/Page';
import { Card, CardTitle } from '../components/ui/card';
import DeskPlaces from '../features/profile/DeskPlaces';
import { PersonView } from '../features/social';
import { socialPersonQueryOptions } from '../services/socialService';

export default function Person({ userId }: { userId: string }) {
  const { data, isError } = useQuery(socialPersonQueryOptions(userId));
  const slots = isError ? null : data?.profile.desk;
  return (
    <Page>
      <PersonView userId={userId} />
      {slots && (
        <Card className="mt-4 max-w-3xl space-y-4 md:mt-6">
          <CardTitle>Desk</CardTitle>
          <DeskPlaces slots={slots} />
        </Card>
      )}
    </Page>
  );
}
