import type { NextRequest } from "next/server"
import { NextResponse } from "next/server"

// SiliconFlow API configuration
const SILICONFLOW_API_URL = "https://api.siliconflow.cn/v1/chat/completions"
const SILICONFLOW_API_KEY = process.env.SILICONFLOW_API_KEY || ""

// 奶茶营养分析系统提示词
const TEA_NUTRITION_SYSTEM_PROMPT = `你是一名专业的营养师，专门为轻茶纪网站的用户提供奶茶营养分析服务。

你的任务是根据用户提供的奶茶成分信息，进行全面的营养价值分析，并给出健康饮用的建议。

请严格按照以下JSON格式返回分析结果：
{
  "nutritionFacts": {
    "calories": 0,          // 预估卡路里
    "sugar": 0,             // 预估糖分(克)
    "fat": 0,               // 预估脂肪(克)
    "protein": 0,           // 预估蛋白质(克)
    "carbohydrates": 0      // 预估碳水化合物(克)
  },
  "healthScore": 0,          // 健康评分(1-10分，10分为最健康)
  "analysis": "",           // 详细分析说明
  "healthAdvice": "",       // 健康饮用建议
  "suitableForDiet": true,   // 是否适合正在减肥的用户
  "betterAlternatives": []   // 更好的替代选择
}

请注意：
1. 分析要客观专业，基于常见奶茶成分的营养价值
2. 健康建议要具体实用，易于用户理解和采纳
3. 避免使用专业术语，确保普通用户能理解
4. 返回内容必须严格符合JSON格式，不要包含任何其他文字`

export async function POST(request: NextRequest) {
  try {
    console.log("=== 奶茶营养分析 API 调用开始 ===")
    console.log("时间:", new Date().toISOString())

    // 检查API密钥
    if (!SILICONFLOW_API_KEY) {
      console.error("错误: API密钥未设置")
      return NextResponse.json({ error: "AI服务配置错误" }, { status: 500 })
    }

    const requestBody = await request.json()
    const { teaName, ingredients = [], userId } = requestBody

    console.log("请求参数:")
    console.log("- 奶茶名称:", teaName)
    console.log("- 成分列表:", ingredients)
    console.log("- 用户ID:", userId)

    // 输入校验
    if (!teaName?.trim() && ingredients.length === 0) {
      console.log("错误: 奶茶信息不完整")
      return NextResponse.json({ error: "请提供奶茶名称或成分信息" }, { status: 400 })
    }

    // 构建用户提示词
    let userPrompt = "请帮我分析一杯奶茶的营养价值。";
    if (teaName) {
      userPrompt += `\n奶茶名称: ${teaName}`
    }
    if (ingredients.length > 0) {
      userPrompt += `\n成分: ${ingredients.join(", ")}`
    }
    userPrompt += "\n\n请按照要求的JSON格式返回分析结果。"

    const messages = [
      { role: "system", content: TEA_NUTRITION_SYSTEM_PROMPT },
      { role: "user", content: userPrompt },
    ]

    console.log("构建的消息数组长度:", messages.length)

    const requestPayload = {
      model: "deepseek-ai/DeepSeek-V3",
      messages: messages,
      max_tokens: 1000,
      temperature: 0.7,
      stream: true,
    }

    console.log("发送到SiliconFlow的请求:")
    console.log("- URL:", SILICONFLOW_API_URL)
    console.log("- Model:", requestPayload.model)

    // 调用AI API
    const response = await fetch(SILICONFLOW_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SILICONFLOW_API_KEY}`,
      },
      body: JSON.stringify(requestPayload),
    })

    console.log("SiliconFlow API 响应状态:", response.status)

    if (!response.ok) {
      let errorText = ""
      try {
        errorText = await response.text()
        console.log("错误响应内容:", errorText)
      } catch (e) {
        console.log("无法读取错误响应内容:", e)
      }

      return NextResponse.json({ error: "AI服务暂时不可用，请稍后重试" }, { status: 500 })
    }

    const reader = response.body?.getReader()
    if (!reader) {
      throw new Error("No reader available from response")
    }

    // Create a streaming response
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder()
        let fullContent = ""

        try {
          while (true) {
            const { done, value } = await reader.read()
            if (done) break

            const chunk = new TextDecoder().decode(value)
            const lines = chunk.split("\n")

            for (const line of lines) {
              if (line.startsWith("data: ")) {
                const data = line.slice(6)
                if (data === "[DONE]") {
                  // 处理完整的响应内容
                  console.log("AI完整响应:", fullContent)

                  try {
                    // 尝试解析JSON
                    const jsonMatch = fullContent.match(/\{[\s\S]*\}/)
                    if (jsonMatch) {
                      const nutritionAnalysis = JSON.parse(jsonMatch[0])
                      console.log("解析的营养分析:", nutritionAnalysis)

                      controller.enqueue(encoder.encode(`data: ${JSON.stringify(nutritionAnalysis)}\n\n`))
                    } else {
                      // 如果无法解析JSON，提供备用分析
                      console.log("无法解析JSON，使用备用分析")
                      const fallbackAnalysis = {
                        nutritionFacts: {
                          calories: 400,
                          sugar: 50,
                          fat: 10,
                          protein: 5,
                          carbohydrates: 60
                        },
                        healthScore: 5,
                        analysis: "根据一般奶茶的营养成分进行估算，实际数值可能因具体配方而异。",
                        healthAdvice: "建议适量饮用，可选择低糖或无糖版本，搭配均衡饮食和适量运动。",
                        suitableForDiet: false,
                        betterAlternatives: ["选择低糖或无糖版本", "减少珍珠等配料", "增加茶的比例"]
                      }

                      controller.enqueue(encoder.encode(`data: ${JSON.stringify(fallbackAnalysis)}\n\n`))
                    }
                  } catch (parseError) {
                    console.error("解析响应失败:", parseError)
                    // 提供备用分析
                    const fallbackAnalysis = {
                      nutritionFacts: {
                        calories: 350,
                        sugar: 45,
                        fat: 8,
                        protein: 4,
                        carbohydrates: 55
                      },
                      healthScore: 4,
                      analysis: "基于常见奶茶的大致营养成分进行分析。",
                      healthAdvice: "奶茶属于高糖高热量饮品，建议控制饮用量，特别是在减肥期间。",
                      suitableForDiet: false,
                      betterAlternatives: ["选择茶饮代替奶茶", "使用代糖", "减少配料"]
                    }

                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(fallbackAnalysis)}\n\n`))
                  }

                  controller.close()
                  return
                } else {
                  try {
                    // 累加完整的响应内容
                    const jsonData = JSON.parse(data)
                    if (jsonData.choices && jsonData.choices[0] && jsonData.choices[0].delta && jsonData.choices[0].delta.content) {
                      fullContent += jsonData.choices[0].delta.content
                    }
                  } catch (e) {
                    console.log("跳过无效的JSON数据行:", data)
                  }
                }
              }
            }
          }
        } catch (error) {
          console.error("流式处理错误:", error)
          controller.error(error)
        }
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    })
  } catch (error) {
    console.error("奶茶营养分析 API 调用错误:", error)

    const encoder = new TextEncoder()
    const errorStream = new ReadableStream({
      start(controller) {
        const errorData = `data: ${JSON.stringify({ error: "营养分析服务暂时不可用" })}\n\n`
        controller.enqueue(encoder.encode(errorData))
        controller.close()
      },
    })

    return new Response(errorStream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    })
  }
}