import React from 'react';
import { useSearchParams } from 'react-router';
import { Page, PageHeader } from '../components/layout/Page';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { AboutMe, MyNotes, PublicNotes } from '../features/notes';

type NotesTab = 'mine' | 'about-me' | 'public';

function parseTab(raw: string | null): NotesTab {
  if (raw === 'about-me' || raw === 'public') return raw;
  return 'mine';
}

interface NotesProps {
  myUserId: string;
  myDisplayName: string;
}

const Notes: React.FC<NotesProps> = ({ myUserId, myDisplayName }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get('tab'));

  function handleTabChange(next: string) {
    const nextTab = parseTab(next);
    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === 'mine') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', nextTab);
    }
    setSearchParams(nextParams, { replace: true });
  }

  return (
    <Page>
      <PageHeader
        title="Notes"
        description="Messages you pinned and notes people want to share."
      />

      <div className="max-w-3xl">
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className="mb-6 w-full sm:max-w-md">
            <TabsTrigger value="mine">My notes</TabsTrigger>
            <TabsTrigger value="about-me">About me</TabsTrigger>
            <TabsTrigger value="public">Public</TabsTrigger>
          </TabsList>

          <TabsContent value="mine">
            {activeTab === 'mine' && <MyNotes myUserId={myUserId} />}
          </TabsContent>
          <TabsContent value="about-me">
            {activeTab === 'about-me' && (
              <AboutMe myUserId={myUserId} myDisplayName={myDisplayName} />
            )}
          </TabsContent>
          <TabsContent value="public">
            {activeTab === 'public' && <PublicNotes myUserId={myUserId} />}
          </TabsContent>
        </Tabs>
      </div>
    </Page>
  );
};

export default Notes;
