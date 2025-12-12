import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { imageBase64 } = await req.json();
    
    if (!imageBase64) {
      return new Response(
        JSON.stringify({ error: 'Image data is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');
    if (!LOVABLE_API_KEY) {
      throw new Error('LOVABLE_API_KEY is not configured');
    }

    console.log('Analyzing image for text content...');

    // First, extract and analyze text from image
    const analysisResponse = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { 
            role: 'system', 
            content: `Kamu adalah AI yang ahli dalam menganalisis gambar dan mendeteksi teks.

Tugas kamu:
1. Ekstrak semua teks yang ada di gambar
2. Tentukan apakah teks tersebut dalam Bahasa Indonesia atau Bahasa Banjar
3. Jika tidak ada teks yang relevan, atau teks dalam bahasa lain, tolak

Bahasa Banjar memiliki ciri-ciri:
- Kata "kada" (tidak), "handak" (mau), "pian" (anda), "ikam" (kamu)
- Kata "napa" (apa), "kayapa" (bagaimana), "dimana" (di mana)
- Kata "nyaman" (enak), "tulak" (pergi), "baisi" (punya)
- Akhiran -nya menjadi -nnya atau tanpa akhiran

Berikan respons dalam format JSON:
{
  "hasText": true/false,
  "extractedText": "teks yang diekstrak",
  "detectedLanguage": "indonesian" atau "banjar" atau "other",
  "confidence": "high/medium/low",
  "reason": "alasan singkat jika ditolak"
}`
          },
          { 
            role: 'user', 
            content: [
              {
                type: 'text',
                text: 'Analisis gambar ini dan ekstrak teks yang ada. Tentukan apakah teksnya dalam Bahasa Indonesia atau Bahasa Banjar.'
              },
              {
                type: 'image_url',
                image_url: {
                  url: imageBase64
                }
              }
            ]
          }
        ],
        temperature: 0.2,
        max_tokens: 1500,
      }),
    });

    if (!analysisResponse.ok) {
      const errorText = await analysisResponse.text();
      console.error('AI Gateway error:', analysisResponse.status, errorText);
      
      if (analysisResponse.status === 429) {
        return new Response(
          JSON.stringify({ error: 'Rate limit exceeded. Please try again later.' }),
          { status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      if (analysisResponse.status === 402) {
        return new Response(
          JSON.stringify({ error: 'Service quota exceeded. Please try again later.' }),
          { status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      
      throw new Error(`AI Gateway error: ${analysisResponse.status}`);
    }

    const analysisData = await analysisResponse.json();
    const analysisContent = analysisData.choices?.[0]?.message?.content?.trim();

    console.log('Analysis result:', analysisContent);

    // Parse the JSON response
    let analysis;
    try {
      // Extract JSON from potential markdown code blocks
      const jsonMatch = analysisContent.match(/```json\n?([\s\S]*?)\n?```/) || 
                        analysisContent.match(/\{[\s\S]*\}/);
      const jsonStr = jsonMatch ? (jsonMatch[1] || jsonMatch[0]) : analysisContent;
      analysis = JSON.parse(jsonStr);
    } catch (e) {
      console.error('Failed to parse analysis:', e);
      return new Response(
        JSON.stringify({ 
          success: false,
          error: 'Tidak dapat menganalisis gambar. Pastikan gambar berisi teks yang jelas.'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if we have valid text
    if (!analysis.hasText || !analysis.extractedText) {
      return new Response(
        JSON.stringify({ 
          success: false,
          error: 'Tidak ditemukan teks dalam gambar ini.'
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Check if language is supported
    if (analysis.detectedLanguage === 'other') {
      return new Response(
        JSON.stringify({ 
          success: false,
          error: `Gambar ini tidak berisi teks Bahasa Indonesia atau Bahasa Banjar. ${analysis.reason || ''}`
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Now translate the extracted text
    const translateDirection = analysis.detectedLanguage === 'indonesian' ? 'id-to-banjar' : 'banjar-to-id';
    
    const translateSystemPrompt = translateDirection === 'id-to-banjar' 
      ? `Kamu adalah penerjemah bahasa yang ahli dalam bahasa Banjar (Kalimantan Selatan). 
         Terjemahkan teks berikut dari Bahasa Indonesia ke Bahasa Banjar.
         Gunakan dialek Banjar yang autentik dan natural.
         Hanya berikan hasil terjemahan, tanpa tambahan apapun.`
      : `Kamu adalah penerjemah bahasa yang ahli dalam bahasa Banjar (Kalimantan Selatan).
         Terjemahkan teks berikut dari Bahasa Banjar ke Bahasa Indonesia.
         Berikan terjemahan yang natural dan baku.
         Hanya berikan hasil terjemahan, tanpa tambahan apapun.`;

    const translateResponse = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${LOVABLE_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [
          { role: 'system', content: translateSystemPrompt },
          { role: 'user', content: analysis.extractedText }
        ],
        temperature: 0.3,
        max_tokens: 2000,
      }),
    });

    if (!translateResponse.ok) {
      throw new Error('Translation failed');
    }

    const translateData = await translateResponse.json();
    const translatedText = translateData.choices?.[0]?.message?.content?.trim();

    console.log(`Translated from ${analysis.detectedLanguage}: "${analysis.extractedText}" -> "${translatedText}"`);

    return new Response(
      JSON.stringify({ 
        success: true,
        extractedText: analysis.extractedText,
        detectedLanguage: analysis.detectedLanguage,
        translatedText,
        direction: translateDirection
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: unknown) {
    console.error('Image analysis error:', error);
    const message = error instanceof Error ? error.message : 'Failed to analyze image';
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
