import { staticToolParams, toolMetadataFor, ToolPage, type ToolParams } from '../../tool-page';

export const dynamicParams = false;
export const generateStaticParams = staticToolParams;

export async function generateMetadata({ params }: { params: Promise<ToolParams> }) {
  return toolMetadataFor('en', await params);
}

export default async function Page({ params }: { params: Promise<ToolParams> }) {
  return <ToolPage locale="en" params={await params} />;
}
