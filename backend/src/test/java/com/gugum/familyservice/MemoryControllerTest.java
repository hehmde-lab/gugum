package com.gugum.familyservice;

import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class MemoryControllerTest {

    @Autowired
    private MockMvc mockMvc;
    @Autowired
    private ObjectMapper objectMapper;

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void ownerCanCreateListAndDeleteMemories() throws Exception {
        String albumResponse = mockMvc.perform(post("/api/collections/1/albums")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Summer 2026\"}"))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        long albumId = objectMapper.readTree(albumResponse).get("id").asLong();

        String response = mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Summer trip\",\"description\":\"Great memories from the lake.\",\"albumId\":" + albumId + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("Summer trip"))
                .andExpect(jsonPath("$.albumId").value(albumId))
                .andReturn().getResponse().getContentAsString();
        long memoryId = objectMapper.readTree(response).get("id").asLong();

        mockMvc.perform(patch("/api/collections/1/memories/{memoryId}", memoryId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Updated trip\",\"description\":\"Updated details.\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Updated trip"))
                .andExpect(jsonPath("$.description").value("Updated details."));

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title", is("Updated trip")));

        mockMvc.perform(delete("/api/collections/1/memories/{memoryId}", memoryId))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isEmpty());

        mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"No album\",\"description\":\"This must fail.\"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"No description\",\"albumId\":" + albumId + "}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.description", nullValue()));
    }
}
