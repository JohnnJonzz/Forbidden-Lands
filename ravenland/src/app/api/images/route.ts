import {requirePhase7MapRead} from "@/server/gameplay/map-read";
import {mutationDenial} from '@/server/mutation-authority';
import {z} from 'zod';
import {isTrustedLocalRequest} from '@/server/local-play';
import {requireLibraryGM} from '@/server/sourcebooks/authority';
import {AIError} from '@/server/ai/config';
import {imageCategories} from '@/lib/images';
import {NextResponse} from 'next/server';
import {ImageLibrary,maxImageBytes} from '@/server/images/library';
export const runtime='nodejs';
export async function GET(request:Request){try{const id=new URL(request.url).searchParams.get('campaignId')??'';requirePhase7MapRead(request,id);return NextResponse.json({images:new ImageLibrary().list(id)},{headers:{'Cache-Control':'no-store'}})}catch{return NextResponse.json({error:'Campaign image library not found'},{status:404})}}
export async function POST(request:Request){const denied=mutationDenial(request);if(denied)return denied;try{
 const origin=request.headers.get('origin');if(origin&&new URL(origin).host!==request.headers.get('host'))throw new Error('Origin mismatch');
 if(!request.headers.get('content-type')?.startsWith('multipart/form-data'))throw new Error('Upload an image file');
 const limit=maxImageBytes+65536;if(Number(request.headers.get('content-length')||0)>limit)throw new Error('Image upload exceeds 8 MB');
 const reader=request.body?.getReader();if(!reader)throw new Error('Empty upload');const chunks:Uint8Array[]=[];let size=0;for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new Error('Image upload exceeds 8 MB')}chunks.push(value)}
 const data=await new Request(request.url,{method:'POST',headers:{'Content-Type':request.headers.get('content-type')!},body:Buffer.concat(chunks)}).formData(),file=data.get('file');if(!(file instanceof File))throw new Error('Choose an image');
 const category=z.enum(imageCategories).parse(data.get('category')??'Player Character');
 const campaignId=String(data.get('campaignId')??'');
 if(!isTrustedLocalRequest(request))requireLibraryGM(request,campaignId);
 const image=await new ImageLibrary().upload(campaignId,{bytes:Buffer.from(await file.arrayBuffer()),type:file.type,name:String(data.get('name')??file.name)},category);return NextResponse.json({image},{status:201});
 }catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Image upload failed'},{status:e instanceof AIError?e.status:400})}}

export async function PATCH(request:Request){const denied=mutationDenial(request);if(denied)return denied;try{const origin=request.headers.get('origin');if(origin&&new URL(origin).host!==request.headers.get('host'))throw new Error('Origin mismatch');const body=await request.text();if(body.length>4096)throw new Error('Invalid image metadata');const input=JSON.parse(body);if(!isTrustedLocalRequest(request))requireLibraryGM(request,input.campaignId);return NextResponse.json({image:new ImageLibrary().updateCategory(input)})}catch(e){return NextResponse.json({error:e instanceof Error?e.message:'Category update failed'},{status:e instanceof AIError?e.status:400})}}
