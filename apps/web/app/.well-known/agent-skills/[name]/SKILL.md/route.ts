import {
  AGENT_DISCOVERY_HEADERS,
  getAgentSkills,
} from '@/lib/agent-ready/discovery';

export const revalidate = false;
export const dynamic = 'force-static';
export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getAgentSkills()).map(skill => ({ name: skill.name }));
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const skill = (await getAgentSkills()).find(item => item.name === name);
  if (!skill) return new Response(null, { status: 404 });
  return new Response(skill.body, {
    headers: {
      ...AGENT_DISCOVERY_HEADERS,
      'Content-Type': 'text/markdown; charset=utf-8',
    },
  });
}
