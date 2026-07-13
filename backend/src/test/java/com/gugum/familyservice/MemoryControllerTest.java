package com.gugum.familyservice;

import static org.hamcrest.Matchers.is;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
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

    @Test
    @WithMockUser(username = "owner@gugum.local", roles = "OWNER")
    void ownerCanCreateAndListMemories() throws Exception {
        mockMvc.perform(post("/api/collections/1/memories")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Summer trip\",\"description\":\"Great memories from the lake.\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("Summer trip"));

        mockMvc.perform(get("/api/collections/1/memories"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].title", is("Summer trip")));
    }
}
